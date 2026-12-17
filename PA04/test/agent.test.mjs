import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENT_LIMITS, MODEL_RETRY, createAgent, newRun } from '../src/agent.mjs';
import { createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createPlanValidator } from '../src/plan-validation.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// Every test here uses a fake model and no network (rubric, criterion 2).
// The agent is the brief's fallback (section 5): code calls the tools in a
// fixed order, the model scores the places and frames the day, and greedy
// code places the times within 12 tool calls.

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const published = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const profiles = createProfileStore([
  { userId: 'u-owner', interests: ['history', 'cafe'], visitedPlaceIds: [] },
  { userId: 'u-friend', interests: ['nightlife'], visitedPlaceIds: [] }
]);
const groupMembers = (groupId, userId) => (groupId === 'g1' && ['u-owner', 'u-friend'].includes(userId) ? ['u-owner', 'u-friend'] : null);
const rainAtThree = createWeatherTable([{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.9 }]);
const budget = { kind: 'group', totalVnd: 1_000_000, memberCapsVnd: [500_000, 400_000] };
const party = [{ label: 'm1', interests: ['history', 'cafe'] }, { label: 'm2', interests: ['nightlife'] }];
const ctx = { userId: 'u-owner', groupId: 'g1', budget, member: 'm1', party };
// Friday 11/12; the trip starts at f06, which is in the matrix but not a candidate.
const request = { dates: ['2026-12-11'], dayStart: '08:00', dayEnd: '22:00', budget, interests: ['food'], start: { placeId: 'f06' }, asOf: '2026-12-11' };

// A fake model: one handler per task, every prompt recorded.
function fakeModel(handlers) {
  const calls = [];
  return {
    calls,
    async generate({ task, system, prompt, input, signal }) {
      calls.push({ task, system, prompt, input });
      const output = await handlers[task](input, { signal, calls });
      return { output, usage: { inputTokens: 1000, outputTokens: 200 }, model: 'fake-model' };
    }
  };
}

// Proposes every place on its first open date, the frame rotating through
// the parts of the day, best first.
const scoreAll = (input) => ({
  candidates: input.places.map((place, index) => ({
    placeId: place.placeId,
    date: Object.keys(place.openings)[0],
    partOfDay: ['morning', 'afternoon', 'evening'][index % 3],
    scores: input.members.map(() => Math.max(0, 10 - index)),
    reasoning: `${place.placeId} matches ${place.interests[0]}.`
  }))
});

function setup({ validatePlan, handlers = {}, limits, now, modelRetry, dataSet = data, weather = rainAtThree, trip = request } = {}) {
  const toolLog = [];
  const modelLog = [];
  const tools = createTools({ data: dataSet, profiles, groupMembers, weather, validatePlan: validatePlan ?? createPlanValidator({ data: dataSet, weather, request: trip }) });
  const model = fakeModel({ score: scoreAll, ...handlers });
  const agent = createAgent({ tools, model, limits, now, modelRetry, onToolCall: (entry) => toolLog.push(entry), onModelCall: (entry) => modelLog.push(entry) });
  return { agent, model, toolLog, modelLog };
}

async function bothPhases(options = {}, selection = {}, { context = ctx, trip = request } = {}) {
  const run = setup({ ...options, trip });
  const proposal = await run.agent.proposeCandidates({ ctx: context, request: trip });
  const built = await run.agent.buildSchedule({ ctx: context, request: trip, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run, ...selection });
  return { ...run, proposal, built };
}

const calls = (toolLog) => toolLog.map(({ tool, args }) => [tool, tool === 'compute_cost' || tool === 'validate_plan' ? args.stops.length : args]);
const at = (clock) => `2026-12-11T${clock}:00+07:00`;

test('phase A: the member who asks, one search per date, then the model scores and frames the places', async () => {
  const { agent, model, toolLog } = setup();
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.deepEqual(calls(toolLog), [['get_profile', { member: 'm1' }], ['search_places', { date: '2026-12-11' }]]);
  assert.deepEqual(model.calls.map((call) => call.task), ['score']);
  assert.deepEqual(proposal.candidates.map((candidate) => candidate.placeId), ['f01', 'f02', 'f04', 'f05', 'f03'], 'best interest match first, then by score');
  assert.deepEqual(proposal.candidates[0], {
    placeId: 'f01', name: data.place('f01').name, category: 'museum', district: 'Quận 3', indoorOutdoor: 'indoor',
    date: '2026-12-11', partOfDay: 'morning', scores: [10, 10], score: 10, reasoning: 'f01 matches history.'
  });
  assert.deepEqual(proposal.memo.places.find((place) => place.placeId === 'f02').openings, { '2026-12-11': [{ from: '08:00', to: '11:00' }, { from: '14:00', to: '20:00' }] });
  assert.equal(proposal.run.toolCalls, 2);
  assert.equal(proposal.warning, null);
});

test('the model sees places and interests by member label, never user ids, group ids, names or emails', async () => {
  const { model, modelLog } = await bothPhases();
  const prompts = JSON.stringify(model.calls) + JSON.stringify(modelLog);
  assert.doesNotMatch(prompts, /u-owner|u-friend|"g1"|@/);
  assert.deepEqual(model.calls[0].input.members.map((member) => member.member), ['m1', 'm2']);
  assert.deepEqual(model.calls[0].input.members[1].interests, ['nightlife']);
});

test('a model that proposes more than 12 places is cut to the 12 best; fewer than 8 is refused', async () => {
  const publishedRequest = { ...request, interests: [], start: { placeId: 'p014' } };
  const many = setup({ dataSet: published, trip: publishedRequest });
  const proposal = await many.agent.proposeCandidates({ ctx, request: publishedRequest });
  assert.equal(proposal.candidates.length, 12);
  assert.deepEqual(proposal.candidates.map((candidate) => candidate.score), [...proposal.candidates.map((candidate) => candidate.score)].sort((a, b) => b - a));

  const few = setup({ dataSet: published, trip: publishedRequest, handlers: { score: (input) => ({ candidates: scoreAll(input).candidates.slice(0, 5) }) } });
  await assert.rejects(few.agent.proposeCandidates({ ctx, request: publishedRequest }), { code: 'model-output-invalid' });
  assert.equal(few.model.calls.length, 2, 'one retry with the errors, then the run stops');
});

test('places, dates, scores and money the model invents are refused', async () => {
  const refused = async (score, trip = request) => {
    const run = setup({ handlers: { score }, trip });
    await assert.rejects(run.agent.proposeCandidates({ ctx, request: trip }), { code: 'model-output-invalid' });
  };
  await refused((input) => ({ candidates: [...scoreAll(input).candidates, { placeId: 'p999', date: '2026-12-11', partOfDay: 'morning', scores: [1, 1], reasoning: 'x' }] }));
  await refused((input) => ({ candidates: scoreAll(input).candidates.map((candidate) => ({ ...candidate, scores: [11, 3] })) }));
  await refused((input) => ({ candidates: scoreAll(input).candidates.map((candidate) => ({ ...candidate, costVnd: 50_000 })) }));
  // The museum is closed on Monday 14/12: a frame on that date is refused.
  const twoDays = { ...request, dates: ['2026-12-11', '2026-12-14'] };
  await refused((input) => ({ candidates: scoreAll(input).candidates.map((candidate) => (candidate.placeId === 'f01' ? { ...candidate, date: '2026-12-14' } : candidate)) }), twoDays);
});

test('phase B: greedy code places the times along the frame, one travel and one menu call per stop, then costs and validates', async () => {
  const { built, model, toolLog } = await bothPhases();
  assert.deepEqual(calls(toolLog).slice(2), [
    ['get_travel_time', { from: 'f06', to: 'f01' }], ['get_menu', { place: 'f01' }],
    ['get_travel_time', { from: 'f01', to: 'f05' }], ['get_menu', { place: 'f05' }],
    ['get_travel_time', { from: 'f05', to: 'f02' }], ['get_menu', { place: 'f02' }],
    ['compute_cost', 3], ['validate_plan', 3]
  ]);
  assert.deepEqual(built.schedule, { stops: [
    { placeId: 'f01', itemIds: ['f01-m2'], startAt: at('08:27'), endAt: at('10:27') },
    { placeId: 'f05', itemIds: ['f05-m1'], startAt: at('10:48'), endAt: at('11:48') },
    { placeId: 'f02', itemIds: ['f02-m1'], startAt: at('14:00'), endAt: at('15:00') }
  ] }, 'the ride from the start, every travel gap and the cafe\'s midday break are respected');
  assert.deepEqual(model.calls.map((call) => call.task), ['score'], 'the model does not place times or add up money');
  assert.deepEqual(built.spending.perPersonCost, { m1: 85_000, m2: 85_000 });
  assert.equal(built.spending.groupTotalVnd, 170_000);
  assert.deepEqual(built.issues, []);
  assert.equal(built.warning, null);
  assert.equal(built.run.toolCalls, 10);
  assert.equal(built.run.repairRounds, 0);
});

test('every logged call has exactly the eval\'s arguments, and plans.jsonl and tool-log.jsonl agree', async () => {
  const allowed = { get_profile: ['member'], search_places: ['type', 'district', 'setting', 'date', 'time', 'priceLevel'], get_menu: ['place'], get_travel_time: ['from', 'to'], get_weather: ['date', 'hour'], compute_cost: ['stops'], validate_plan: ['stops'] };
  const { built, toolLog } = await bothPhases({}, { pinnedPlaceIds: ['f04'] });
  assert.equal(toolLog.length, built.run.toolCalls);
  assert.deepEqual(toolLog.map((entry) => entry.seq), Array.from({ length: toolLog.length }, (_, index) => index + 1));
  for (const entry of toolLog) {
    assert.ok(Object.keys(entry.args).every((key) => allowed[entry.tool].includes(key)), JSON.stringify(entry));
    assert.equal(entry.ok, true);
  }
  const { stops } = toolLog.find((entry) => entry.tool === 'compute_cost').args;
  assert.deepEqual(stops[0], { date: '2026-12-11', place: 'f01', start: '08:27', end: '10:27', items: [{ item: 'f01-m2' }] });
});

test('a pinned place is in the schedule and a removed place is not', async () => {
  const { built, toolLog } = await bothPhases({}, { pinnedPlaceIds: ['f04'], removedPlaceIds: ['f05'] });
  assert.deepEqual(built.schedule.stops.map((stop) => [stop.placeId, stop.startAt, stop.endAt]), [['f01', at('08:27'), at('10:27')], ['f04', at('19:00'), at('20:00')]]);
  assert.ok(calls(toolLog).some(([tool, args]) => tool === 'get_weather' && args.date === '2026-12-11'), 'an outdoor place inside the forecast needs the weather');
  assert.deepEqual(built.issues, []);
});

test('a pinned place keeps its money while other stops are added', async () => {
  // Calls are plenty here, so only money decides. The pinned beer is 40,000
  // VND: the market (25,000) and the cafe (30,000) would leave no room for it.
  const tight = { kind: 'group', totalVnd: 140_000, memberCapsVnd: [70_000, 70_000] };
  const { built, toolLog } = await bothPhases({ limits: { ...AGENT_LIMITS, maxToolCalls: 40 } }, { pinnedPlaceIds: ['f04'] }, { context: { ...ctx, budget: tight }, trip: { ...request, budget: tight } });
  assert.deepEqual(calls(toolLog)[2], ['get_menu', { place: 'f04' }], 'the pinned menu comes first');
  assert.deepEqual(built.schedule.stops.map((stop) => stop.placeId), ['f01', 'f03', 'f04']);
  assert.deepEqual(built.spending.perPersonCost, { m1: 70_000, m2: 70_000 });
  assert.deepEqual(built.issues, []);
});

test('an outdoor stop moves past an hour above 60% rain', async () => {
  const showers = createWeatherTable([{ hour: at('12:00'), rainProbability: 0.9 }, { hour: at('13:00'), rainProbability: 0.6 }]);
  const { built } = await bothPhases({ weather: showers }, { removedPlaceIds: ['f01', 'f02', 'f04', 'f05'] });
  // The park is framed for the afternoon: 12:00 is rainy, 13:00 (exactly 60%) is allowed.
  assert.deepEqual(built.schedule.stops.map((stop) => [stop.placeId, stop.startAt, stop.endAt]), [['f03', at('13:00'), at('14:00')]]);
  assert.deepEqual(built.issues, []);
});

test('a stop that would go over the budget is left out; money comes from compute_cost', async () => {
  const solo = { userId: 'u-owner', groupId: null, budget: { kind: 'individual', amountVnd: 55_000 }, member: 'me', party: [{ label: 'me', interests: ['history', 'cafe'] }] };
  const trip = { ...request, budget: solo.budget };
  // The museum ticket is 30,000 VND: the 30,000 VND cafe would take the plan
  // to 60,000, so it is left out; the 25,000 VND market still fits.
  const { built } = await bothPhases({}, { removedPlaceIds: ['f03'] }, { context: solo, trip });
  assert.deepEqual(built.schedule.stops.map((stop) => stop.placeId), ['f01', 'f05']);
  assert.deepEqual(built.spending.perPersonCost, { me: 55_000 });
  assert.deepEqual(built.issues, []);
});

test('every trip date gets a stop: a date with no framed place takes the best place open that day', async () => {
  // Friday 11/12 and Monday 14/12; the fake frames every place on Friday.
  const trip = { ...request, dates: ['2026-12-11', '2026-12-14'] };
  const { built, toolLog } = await bothPhases({}, {}, { trip });
  assert.deepEqual(calls(toolLog).slice(1, 3), [['search_places', { date: '2026-12-11' }], ['search_places', { date: '2026-12-14' }]]);
  const days = built.schedule.stops.map((stop) => stop.startAt.slice(0, 10));
  assert.deepEqual([...new Set(days)], ['2026-12-11', '2026-12-14']);
  assert.ok(!built.schedule.stops.some((stop) => stop.placeId === 'f01' && stop.startAt.startsWith('2026-12-14')), 'the museum is closed on Monday');
  assert.deepEqual(built.issues, []);
  assert.ok(built.run.toolCalls <= 12);
});

test('the limits are the brief\'s: 2 repair rounds, 12 tool calls, 90 seconds', () => {
  assert.deepEqual(AGENT_LIMITS, { maxRepairRounds: 2, maxToolCalls: 12, maxMs: 90_000 });
  assert.deepEqual(newRun(), { toolCalls: 0, repairRounds: 0, elapsedMs: 0, limitHit: null, modelCalls: 0, inputTokens: 0, outputTokens: 0 });
});

test('limit: after 2 repair rounds the best draft comes back with a red warning', async () => {
  // Calls are not what stops this run: only the repair rounds can.
  const { built, toolLog } = await bothPhases({
    limits: { ...AGENT_LIMITS, maxToolCalls: 40 },
    validatePlan: ({ plan }) => [{ rule: 'opening-hours', stopIndex: plan.stops.length - 1, detail: 'fake' }]
  });
  const drafts = toolLog.filter((entry) => entry.tool === 'validate_plan').map((entry) => entry.args.stops.length);
  assert.equal(drafts.length, 3, 'the first draft and two repairs, no third repair');
  assert.deepEqual(drafts, [drafts[0], drafts[0] - 1, drafts[0] - 2], 'each repair drops the stop the validator names');
  assert.equal(built.run.repairRounds, 2);
  assert.equal(built.run.limitHit, 'repair-rounds');
  assert.equal(built.warning.rule, 'limit-warning');
  assert.equal(built.warning.limit, 'repair-rounds');
  assert.equal(built.issues.length, 1);
  assert.ok(built.schedule, 'the best draft is still shown');
});

test('limit: the thirteenth tool call is never made', async () => {
  const { built, toolLog } = await bothPhases({ validatePlan: ({ plan }) => [{ rule: 'travel-gap', stopIndex: plan.stops.length - 1, detail: 'fake' }] });
  assert.equal(toolLog.length, 12);
  assert.equal(built.run.toolCalls, 12);
  assert.equal(built.run.repairRounds, 1, 'a second repair would need calls 13 and 14');
  assert.equal(built.run.limitHit, 'tool-calls');
  assert.equal(built.warning.limit, 'tool-calls');
  assert.equal(built.schedule.stops.length, 2, 'the best draft so far is returned');
});

test('limit: a second search needs a tool call the agent does not have, so no further call is made', async () => {
  // Phase A makes two calls (get_profile, search_places). With room for one,
  // the backstop in the agent's own tool wrapper must stop the second.
  const { agent, toolLog } = setup({ limits: { ...AGENT_LIMITS, maxToolCalls: 1 } });
  const outcome = await agent.proposeCandidates({ ctx, request }).then((value) => ({ value }), (error) => ({ error }));
  assert.equal(toolLog.length, 1, 'the second call is never made');
  const hit = outcome.error?.limit ?? outcome.error?.code ?? outcome.value?.run?.limitHit ?? outcome.value?.warning?.limit;
  assert.match(String(hit), /tool-calls/);
});

test('limit: a run that passes 90 seconds stops with the best draft', async () => {
  let clock = 0;
  const now = () => clock;
  const { built, proposal } = await bothPhases({
    now,
    handlers: { score: (input) => { clock += 40_000; return scoreAll(input); } },
    validatePlan: () => { clock += 60_000; return [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }]; }
  });
  assert.equal(proposal.run.elapsedMs, 40_000);
  assert.equal(built.run.limitHit, 'time', 'the time counts across both phases');
  assert.ok(built.run.elapsedMs >= 90_000);
  assert.equal(built.warning.limit, 'time');
  assert.equal(built.schedule.stops.length, 3);
});

test('limit: a model call still running at 90 seconds is aborted', async () => {
  const context = setup({
    limits: { ...AGENT_LIMITS, maxMs: 30 },
    handlers: { score: (input, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))) }
  });
  const started = Date.now();
  const proposal = await context.agent.proposeCandidates({ ctx, request });
  assert.ok(Date.now() - started < 1_000);
  assert.equal(proposal.run.limitHit, 'time');
  assert.deepEqual(proposal.candidates, []);
  assert.equal(proposal.warning.limit, 'time');
});

// A timer can fire a moment before the clock reads its time: Node schedules
// timers on the event loop's cached time, so a 30 ms timer may run when
// Date.now() says 29 ms have passed. The cut-off at the time limit must still
// count as the time limit, not as a failed model call. A clock that never
// moves makes that moment certain.
test('limit: the timer at the time limit is the time limit even if the clock reads just under it', async () => {
  const context = setup({
    limits: { ...AGENT_LIMITS, maxMs: 30 },
    now: () => 0,
    handlers: { score: (input, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))) }
  });
  const proposal = await context.agent.proposeCandidates({ ctx, request });
  assert.equal(proposal.run.limitHit, 'time');
  assert.deepEqual(proposal.candidates, []);
  assert.equal(proposal.warning.limit, 'time');
});

// Pins and the 12 tool calls. Each stop costs a menu call and, after the
// first stop of a day or from a start place, a travel call; the final cost
// and validation take two more. Phase B keeps calls back only for what the
// schedule still needs, and refuses pins that cannot fit before it calls a
// tool.
const roomy = { kind: 'group', totalVnd: 20_000_000, memberCapsVnd: [5_000_000, 5_000_000] };
const publishedTrip = (dates) => ({ dates, dayStart: '08:00', dayEnd: '21:00', budget: roomy, interests: ['food'], asOf: '2026-12-10' });

async function pinOnPublished(trip, pinCount) {
  const run = setup({ dataSet: published, weather: createWeatherTable([]), trip });
  const context = { ...ctx, budget: roomy };
  const proposal = await run.agent.proposeCandidates({ ctx: context, request: trip });
  const pinnedPlaceIds = proposal.candidates.slice(0, pinCount).map((candidate) => candidate.placeId);
  const phaseA = run.toolLog.length;
  const built = run.agent.buildSchedule({ ctx: context, request: trip, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run, pinnedPlaceIds });
  return { ...run, proposal, pinnedPlaceIds, phaseA, built };
}

test('pins on one day still leave a stop for every later day when there is no start place', async () => {
  const trip = publishedTrip(['2026-12-18', '2026-12-19', '2026-12-20']);
  const { proposal, pinnedPlaceIds, built: pending } = await pinOnPublished(trip, 2);
  assert.deepEqual(proposal.candidates.filter((candidate) => pinnedPlaceIds.includes(candidate.placeId)).map((candidate) => candidate.date), ['2026-12-18', '2026-12-18'], 'both pins are framed on the first day');
  const built = await pending;
  const placed = built.schedule.stops.map((stop) => stop.placeId);
  for (const placeId of pinnedPlaceIds) assert.ok(placed.includes(placeId), `${placeId} is pinned`);
  assert.deepEqual([...new Set(built.schedule.stops.map((stop) => stop.startAt.slice(0, 10)))], trip.dates, 'a stop on every day');
  assert.deepEqual(built.issues, []);
  assert.ok(built.run.toolCalls <= 12);
});

test('pins that cannot fit in 12 tool calls are refused before phase B calls a tool, with the room the trip has', async () => {
  const oneDay = publishedTrip(['2026-12-18']);
  const four = await pinOnPublished(oneDay, 4);
  const built = await four.built;
  const placed = built.schedule.stops.map((stop) => stop.placeId);
  assert.ok(four.pinnedPlaceIds.every((placeId) => placed.includes(placeId)), 'four pins fit one day');
  assert.deepEqual(built.issues, []);

  const five = await pinOnPublished(oneDay, 5);
  await assert.rejects(five.built, (error) => error.code === 'too-many-pins' && error.status === 422 && /room for 4 stops/.test(error.message));
  assert.equal(five.toolLog.length, five.phaseA, 'no phase B call was made');

  const threeDays = await pinOnPublished(publishedTrip(['2026-12-18', '2026-12-19', '2026-12-20']), 3);
  await assert.rejects(threeDays.built, (error) => error.code === 'too-many-pins' && /at least one on each day/.test(error.message), 'three pins on one day leave no calls for the other two days');
});

test('when no confirmed place fits, phase B says so instead of costing an empty plan', async () => {
  const solo = { userId: 'u-owner', groupId: null, budget: { kind: 'individual', amountVnd: 10_000 }, member: 'me', party: [{ label: 'me', interests: ['history', 'cafe'] }] };
  const trip = { ...request, budget: solo.budget };
  // search_places already leaves out what a budget cannot pay for, so the
  // proposal is made with the group's budget and phase B runs with 10,000
  // VND: every place left costs 25,000 VND or more; the free park is removed.
  const run = setup({ trip });
  const proposal = await run.agent.proposeCandidates({ ctx, request });
  await assert.rejects(
    run.agent.buildSchedule({ ctx: solo, request: trip, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run, removedPlaceIds: ['f03'] }),
    (error) => error.code === 'no-stop-fits' && error.status === 422
  );
});

// A model call can fail for a passing reason: the API is overloaded (529),
// rate-limited (429), has a server error, or the connection drops. Those are
// tried again, twice at most, inside the 90 seconds. A refusal, a bad key or
// a bad request is not.
const failing = (errors) => (input) => {
  const error = errors.shift();
  if (error) throw error;
  return scoreAll(input);
};
const apiError = (status) => Object.assign(new Error(`API error ${status}`), { status });
const noWait = { retries: 2, delayMs: 0 };

test('a model call that fails for a passing reason is tried again, twice at most', async () => {
  assert.deepEqual(MODEL_RETRY, { retries: 2, delayMs: 1_000 });
  const connection = Object.assign(new Error('Connection error.'), { name: 'APIConnectionError' });
  const { agent, model, modelLog } = setup({ modelRetry: noWait, handlers: { score: failing([apiError(529), connection]) } });
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.ok(proposal.candidates.length > 0, 'the third try answers');
  assert.equal(model.calls.length, 3);
  assert.equal(proposal.run.modelCalls, 3, 'every try is counted');
  assert.deepEqual(modelLog.map((entry) => entry.error ?? 'ok'), ['API error 529', 'Connection error.', 'ok'], 'every try is logged');

  const tired = setup({ modelRetry: noWait, handlers: { score: failing([apiError(529), apiError(503), apiError(429)]) } });
  await assert.rejects(tired.agent.proposeCandidates({ ctx, request }), (error) => error.code === 'model-failed' && /429/.test(error.message));
  assert.equal(tired.model.calls.length, 3, 'two retries, then the error');
});

test('a refusal, a bad key or a bad request is not tried again', async () => {
  for (const error of [apiError(401), apiError(400), new Error('The model refused the request (cyber).')]) {
    const { agent, model } = setup({ modelRetry: noWait, handlers: { score: failing([error]) } });
    await assert.rejects(agent.proposeCandidates({ ctx, request }), (thrown) => thrown.code === 'model-failed');
    assert.equal(model.calls.length, 1, error.message);
  }
});

test('a retry that would pass 90 seconds is not made', async () => {
  let clock = 0;
  const { agent, model } = setup({
    now: () => clock,
    modelRetry: { retries: 2, delayMs: 1_000 },
    handlers: { score: () => { clock += 89_500; throw apiError(529); } }
  });
  await assert.rejects(agent.proposeCandidates({ ctx, request }), (error) => error.code === 'model-failed');
  assert.equal(model.calls.length, 1, 'waiting one second would cross the time limit');
});

test('a run that already hit a limit makes no further calls', async () => {
  const context = setup();
  const proposal = await context.agent.proposeCandidates({ ctx, request });
  const built = await context.agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: { ...proposal.run, limitHit: 'time' } });
  assert.equal(context.toolLog.length, 2);
  assert.equal(built.schedule, null);
  assert.equal(built.warning.limit, 'time');
});

test('every member\'s interests reach the model and the ranking, however many members there are', async () => {
  const wide = createProfileStore(['a', 'b', 'c', 'd'].map((userId) => ({ userId, interests: [], visitedPlaceIds: [] })));
  const widened = [['history', 'culture', 'food'], ['cafe', 'photography', 'view'], ['street_food', 'nightlife', 'local_life'], ['shopping', 'art', 'nature']]
    .map((interests, index) => ({ label: `m${index + 1}`, interests }));
  const tools = createTools({ data, profiles: wide, groupMembers: () => ['a', 'b', 'c', 'd'], weather: rainAtThree, validatePlan: () => [] });
  const model = fakeModel({ score: scoreAll });
  const agent = createAgent({ tools, model });
  const four = { kind: 'group', totalVnd: 4_000_000, memberCapsVnd: [1_000_000, 1_000_000, 1_000_000, 1_000_000] };
  const proposal = await agent.proposeCandidates({ ctx: { userId: 'a', groupId: 'g', budget: four, member: 'm1', party: widened }, request: { ...request, budget: four, interests: widened.flatMap((member) => member.interests) } });
  assert.deepEqual(model.calls[0].input.members.map((member) => member.interests), widened.map((member) => member.interests));
  assert.deepEqual(proposal.candidates.map((candidate) => candidate.placeId), ['f01', 'f03', 'f04', 'f05', 'f02'], 'the park matches nature (m4) and photography (m2), so it ranks above the cafe');
});
