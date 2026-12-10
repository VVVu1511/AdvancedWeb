import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENT_LIMITS, createAgent, newRun } from '../src/agent.mjs';
import { createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// Every test here uses a fake model and no network (rubric, criterion 2).

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const published = await loadPlaceData(fileURLToPath(new URL('../atp-data-export/', import.meta.url)));
const profiles = createProfileStore([
  { userId: 'u-owner', interests: ['history', 'cafe'], visitedPlaceIds: [] },
  { userId: 'u-friend', interests: ['nightlife'], visitedPlaceIds: [] }
]);
const groupMembers = (groupId, userId) => (groupId === 'g1' && ['u-owner', 'u-friend'].includes(userId) ? ['u-owner', 'u-friend'] : null);
const weather = createWeatherTable([{ hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.9 }]);
const ctx = { userId: 'u-owner', groupId: 'g1', budget: { kind: 'group', totalVnd: 1_000_000, memberCapsVnd: [500_000, 400_000] } };
const request = { dates: ['2026-12-11'], dayStart: '08:00', dayEnd: '22:00', budget: ctx.budget, interests: ['food'] };

const goodStops = [
  { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T11:00:00+07:00' },
  { placeId: 'f02', itemIds: ['f02-m1'], startAt: '2026-12-11T14:00:00+07:00', endAt: '2026-12-11T15:00:00+07:00' },
  { placeId: 'f04', itemIds: ['f04-m1'], startAt: '2026-12-11T19:30:00+07:00', endAt: '2026-12-11T20:30:00+07:00' }
];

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

const scoreAll = (input) => ({
  candidates: input.places.map((place, index) => ({
    placeId: place.placeId,
    date: '2026-12-11',
    partOfDay: ['morning', 'afternoon', 'evening'][index % 3],
    scores: input.members.map(() => Math.max(0, 10 - index)),
    reasoning: `${place.name} matches ${place.interests[0]}.`
  }))
});

function setup({ validatePlan = () => [], handlers = {}, limits, now, dataSet = data } = {}) {
  const toolLog = [];
  const modelLog = [];
  const tools = createTools({ data: dataSet, profiles, groupMembers, weather, validatePlan });
  const model = fakeModel({ score: scoreAll, schedule: () => ({ stops: goodStops }), repair: () => ({ stops: goodStops }), ...handlers });
  const agent = createAgent({ tools, model, limits, now, onToolCall: (entry) => toolLog.push(entry), onModelCall: (entry) => modelLog.push(entry) });
  return { agent, model, toolLog, modelLog };
}

async function bothPhases(options = {}, selection = {}) {
  const context = setup(options);
  const proposal = await context.agent.proposeCandidates({ ctx, request });
  const built = await context.agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run, ...selection });
  return { ...context, proposal, built };
}

test('phase A collects candidates with the first three tools and the model scores them', async () => {
  const { agent, model, toolLog } = setup();
  const proposal = await agent.proposeCandidates({ ctx, request });
  assert.deepEqual(toolLog.map((entry) => entry.tool), ['get_profile', 'search_places', 'get_menu']);
  assert.deepEqual(proposal.candidates.map((candidate) => candidate.placeId), ['f01', 'f02', 'f04', 'f05', 'f03'], 'best interest match first; f06 has no menu');
  const first = proposal.candidates[0];
  assert.deepEqual(first.scores, [10, 10]);
  assert.equal(first.score, 10);
  assert.match(first.reasoning, /matches/);
  assert.equal(first.partOfDay, 'morning');
  assert.equal(proposal.warning, null);
  assert.equal(proposal.run.toolCalls, 3);
  assert.equal(model.calls.length, 1);
});

test('the model sees places and interests only, never user ids, names or emails', async () => {
  const { model, modelLog } = await bothPhases();
  for (const call of model.calls) {
    const text = `${call.system}\n${call.prompt}`;
    assert.doesNotMatch(text, /u-owner|u-friend|g1|@/, call.task);
  }
  assert.match(model.calls[0].prompt, /nightlife/, 'member interests are in the prompt');
  assert.equal(modelLog.length, model.calls.length, 'every prompt is logged');
});

test('a model that proposes more than 12 places is cut to the 12 best; fewer than 8 is refused', async () => {
  const publishedRequest = { ...request, interests: [] };
  const many = setup({ dataSet: published });
  const proposal = await many.agent.proposeCandidates({ ctx, request: publishedRequest });
  assert.equal(proposal.candidates.length, 12);
  assert.deepEqual(proposal.candidates.map((candidate) => candidate.score), [...proposal.candidates.map((candidate) => candidate.score)].sort((a, b) => b - a));

  const few = setup({ dataSet: published, handlers: { score: (input) => ({ candidates: scoreAll(input).candidates.slice(0, 5) }) } });
  await assert.rejects(few.agent.proposeCandidates({ ctx, request: publishedRequest }), { code: 'model-output-invalid' });
  assert.equal(few.model.calls.length, 2, 'one retry with the errors, then the run stops');
});

test('scores and places the model invents are refused', async () => {
  const invented = setup({ handlers: { score: (input) => ({ candidates: [...scoreAll(input).candidates, { placeId: 'p999', date: '2026-12-11', partOfDay: 'morning', scores: [1, 1], reasoning: 'x' }] }) } });
  await assert.rejects(invented.agent.proposeCandidates({ ctx, request }), { code: 'model-output-invalid' });
  const outOfRange = setup({ handlers: { score: (input) => ({ candidates: scoreAll(input).candidates.map((candidate) => ({ ...candidate, scores: [11, 3] })) }) } });
  await assert.rejects(outOfRange.agent.proposeCandidates({ ctx, request }), { code: 'model-output-invalid' });
});

test('phase B builds, costs and validates the schedule; money comes from compute_cost', async () => {
  const { built, toolLog } = await bothPhases({}, { removedPlaceIds: ['f05', 'f03'] });
  assert.deepEqual(toolLog.map((entry) => entry.tool).slice(3), ['get_travel_time', 'get_weather', 'compute_cost', 'validate_plan']);
  assert.deepEqual(built.schedule, { stops: goodStops });
  assert.equal(built.spending.perPersonVnd, 60_000 + 30_000 + 40_000);
  assert.equal(built.spending.groupTotalVnd, 2 * 130_000);
  assert.deepEqual(built.issues, []);
  assert.equal(built.warning, null);
  assert.equal(built.run.toolCalls, 7);
  assert.equal(built.run.repairRounds, 0);
});

test('a pinned place is kept and a removed place stays out, or the model must repair', async () => {
  const { built, model } = await bothPhases({
    handlers: { repair: (input) => ({ stops: [...input.stops.filter((stop) => stop.placeId !== 'f04'), { placeId: 'f05', itemIds: ['f05-m1'], startAt: '2026-12-11T21:00:00+07:00', endAt: '2026-12-11T21:45:00+07:00' }] }) }
  }, { pinnedPlaceIds: ['f05'], removedPlaceIds: ['f04'] });
  const first = model.calls.find((call) => call.task === 'repair');
  assert.deepEqual(first.input.issues.map((issue) => issue.rule).sort(), ['selection', 'selection'], 'f05 missing and f04 removed');
  assert.deepEqual(built.schedule.stops.map((stop) => stop.placeId), ['f01', 'f02', 'f05']);
  assert.equal(built.run.repairRounds, 1);
  assert.deepEqual(built.issues, []);
});

test('a total written by the model is a schema error, never used', async () => {
  const { built } = await bothPhases({
    handlers: { schedule: () => ({ stops: goodStops.map((stop) => ({ ...stop, perPersonVnd: 1 })) }) }
  });
  assert.equal(built.run.repairRounds, 1, 'the schema error triggered a repair');
  assert.equal(built.spending.perPersonVnd, 130_000);
});

test('every tool call is logged, so plans.jsonl and tool-log.jsonl agree', async () => {
  const { built, toolLog } = await bothPhases({ validatePlan: () => [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }] });
  assert.equal(toolLog.length, built.run.toolCalls);
  assert.deepEqual(toolLog.map((entry) => entry.seq), Array.from({ length: toolLog.length }, (_, index) => index + 1));
  assert.ok(toolLog.every((entry) => typeof entry.args === 'object' && typeof entry.ok === 'boolean'));
});

test('the limits are the brief\'s: 2 repair rounds, 12 tool calls, 90 seconds', () => {
  assert.deepEqual(AGENT_LIMITS, { maxRepairRounds: 2, maxToolCalls: 12, maxMs: 90_000 });
  assert.deepEqual(newRun(), { toolCalls: 0, repairRounds: 0, elapsedMs: 0, limitHit: null, modelCalls: 0, inputTokens: 0, outputTokens: 0 });
});

test('limit: after 2 repair rounds the best draft comes back with a red warning', async () => {
  let round = 0;
  const { built, model } = await bothPhases({
    validatePlan: (input) => input.plan.stops.slice(0, 3 - Math.min(round, 2)).map((_, stopIndex) => ({ rule: 'opening-hours', stopIndex, detail: 'fake' })),
    handlers: { repair: () => { round += 1; return { stops: goodStops }; } }
  });
  assert.equal(built.run.repairRounds, 2);
  assert.equal(built.run.limitHit, 'repair-rounds');
  assert.equal(model.calls.filter((call) => call.task === 'repair').length, 2, 'no third repair');
  assert.equal(built.issues.length, 1, 'the best draft is the one with the fewest issues');
  assert.equal(built.warning.rule, 'limit-warning');
  assert.equal(built.warning.limit, 'repair-rounds');
  assert.ok(built.schedule, 'the best draft is still shown');
});

test('limit: the thirteenth tool call is never made', async () => {
  const context = setup({ validatePlan: () => [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }] });
  const proposal = await context.agent.proposeCandidates({ ctx, request });
  const run = { ...proposal.run, toolCalls: 8 };
  const built = await context.agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run });
  assert.equal(built.run.toolCalls, 12);
  assert.equal(built.run.limitHit, 'tool-calls');
  assert.equal(context.toolLog.length, 3 + 4, 'calls 9 to 12 ran; the 13th did not');
  assert.equal(built.warning.limit, 'tool-calls');
  assert.ok(built.schedule, 'the best draft so far is returned');
});

test('limit: a run that passes 90 seconds stops with the best draft', async () => {
  let clock = 0;
  const now = () => clock;
  const { built, proposal } = await bothPhases({
    now,
    handlers: {
      score: (input) => { clock += 40_000; return scoreAll(input); },
      schedule: () => { clock += 40_000; return { stops: goodStops }; },
      repair: () => { clock += 40_000; return { stops: goodStops }; }
    },
    validatePlan: () => [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }]
  });
  assert.equal(proposal.run.elapsedMs, 40_000);
  assert.equal(built.run.limitHit, 'time', 'the time counts across both phases');
  assert.ok(built.run.elapsedMs >= 90_000);
  assert.equal(built.warning.limit, 'time');
  assert.deepEqual(built.schedule, { stops: goodStops });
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

test('a run that already hit a limit makes no further calls', async () => {
  const context = setup();
  const proposal = await context.agent.proposeCandidates({ ctx, request });
  const built = await context.agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: { ...proposal.run, limitHit: 'time' } });
  assert.equal(context.toolLog.length, 3);
  assert.equal(built.schedule, null);
  assert.equal(built.warning.limit, 'time');
});

test('every member\'s interests reach the search, however many members there are', async () => {
  const wide = createProfileStore([
    { userId: 'a', interests: ['history', 'culture', 'food'], visitedPlaceIds: [] },
    { userId: 'b', interests: ['cafe', 'photography', 'view'], visitedPlaceIds: [] },
    { userId: 'c', interests: ['street_food', 'nightlife', 'local_life'], visitedPlaceIds: [] },
    { userId: 'd', interests: ['shopping', 'art', 'nature'], visitedPlaceIds: [] }
  ]);
  const toolLog = [];
  const tools = createTools({ data, profiles: wide, groupMembers: () => ['a', 'b', 'c', 'd'], weather, validatePlan: () => [] });
  const agent = createAgent({ tools, model: fakeModel({ score: scoreAll }), onToolCall: (entry) => toolLog.push(entry) });
  const budget = { kind: 'group', totalVnd: 4_000_000, memberCapsVnd: [1_000_000, 1_000_000, 1_000_000, 1_000_000] };
  await agent.proposeCandidates({ ctx: { userId: 'a', groupId: 'g', budget }, request: { ...request, budget } });
  const searched = toolLog.find((entry) => entry.tool === 'search_places').args.interests;
  for (const interest of ['art', 'nature', 'food']) assert.ok(searched.includes(interest), interest);
});

test('a stop outside the requested days and hours is repaired (trip-window)', async () => {
  const early = goodStops.map((stop, index) => (index === 0 ? { ...stop, startAt: '2026-12-11T06:00:00+07:00', endAt: '2026-12-11T07:00:00+07:00' } : stop));
  const { built, model } = await bothPhases({ handlers: { schedule: () => ({ stops: early }), repair: () => ({ stops: goodStops }) } });
  assert.equal(built.run.repairRounds, 1);
  const repair = model.calls.find((call) => call.task === 'repair');
  assert.deepEqual(repair.input.issues.map((issue) => issue.rule), ['trip-window']);
  assert.deepEqual(built.issues, []);
});
