import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAgentService, PLAN_QUOTA } from '../src/agent-service.mjs';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { GroupStore } from '../src/groups.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// The agent service (contract C11): POST /plans runs phase A and stores a
// private draft for the confirmation API; buildSchedule runs phase B when the
// owner confirms. A fake model, no network.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const profiles = createProfileStore([
  { userId: 'demo-linh', interests: ['history', 'food'], visitedPlaceIds: [] },
  { userId: 'demo-thai', interests: ['cafe'], visitedPlaceIds: [] }
], { data });
const trip = { dates: ['2026-12-18'], dayStart: '08:00', dayEnd: '21:00', interests: ['view'] };

// Scores every searched place and frames it on its first open date. The
// model has one task: the times are placed by code (docs/agent.md).
function fakeModel({ fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async generate({ task, system, prompt, input }) {
      calls.push({ task, system, prompt, input });
      if (fail) throw new Error('overloaded');
      return {
        output: { candidates: input.places.map((place, index) => ({ placeId: place.placeId, date: Object.keys(place.openings)[0], partOfDay: ['morning', 'afternoon', 'evening'][index % 3], scores: input.members.map(() => Math.max(0, 9 - Math.floor(index / 2))), reasoning: `${place.name} fits the group's interests.` })) },
        usage: { inputTokens: 1_000, outputTokens: 300 },
        model: 'fake-model'
      };
    }
  };
}

function setup({ caps = [1_500_000, 1_000_000], model = fakeModel(), weather = createWeatherTable([]), planQuota, now } = {}) {
  const groups = new GroupStore();
  const { id: groupId } = groups.create({ ownerId: 'demo-linh', totalCapVnd: 3_000_000, inviteToken: 'team' });
  groups.join('team', 'demo-thai');
  if (caps[0] !== null) groups.setPersonalCap(groupId, 'demo-linh', 'demo-linh', caps[0]);
  if (caps[1] !== null) groups.setPersonalCap(groupId, 'demo-thai', 'demo-thai', caps[1]);
  const drafts = new Map();
  let sequence = 0;
  const service = createAgentService({ data, groups, drafts, profiles, model, weather: () => weather, newId: () => `plan-${(sequence += 1)}`, today: () => '2026-12-10', planQuota, now });
  const confirmation = createConfirmationApi({ groups, drafts, data, buildSchedule: service.buildSchedule, validateForSave: service.validateForSave });
  return { service, confirmation, groups, groupId, drafts, model };
}

const post = (service, userId, body) => service.handle({ method: 'POST', path: '/plans', userId, body });

test('a member asks for a group plan: phase A stores a private draft with 8 to 12 scored candidates', async () => {
  const { service, confirmation, drafts, groupId } = setup();
  const response = await post(service, 'demo-thai', { request: trip, party: 'group' });
  assert.equal(response.status, 201);
  assert.equal(response.body.planId, 'plan-1');
  const draft = drafts.get('plan-1');
  assert.equal(draft.ownerId, 'demo-thai');
  assert.equal(draft.groupId, groupId);
  assert.equal(draft.phase, 'candidate-review');
  assert.deepEqual(draft.budget, { kind: 'group', totalVnd: 3_000_000, memberCapsVnd: [1_500_000, 1_000_000] }, 'caps come from the group store');
  assert.equal(draft.run.toolCalls, 2, 'get_profile and one search_places for the one date');
  assert.equal(draft.request.asOf, '2026-12-10', 'the server sets the day the plan is made');
  assert.deepEqual(JSON.parse(JSON.stringify(draft)), draft, 'the draft survives the JSON store');

  const owner = await confirmation.handle({ method: 'GET', path: '/plans/plan-1/candidates', userId: 'demo-thai' });
  assert.equal(owner.status, 200);
  assert.ok(owner.body.candidates.length >= 8 && owner.body.candidates.length <= 12);
  for (const candidate of owner.body.candidates) {
    assert.ok(candidate.name && candidate.reasoning && candidate.score >= 0 && candidate.score <= 10);
    assert.match(candidate.timeOfDay, /^(morning|afternoon|evening)$/);
  }
  const otherMember = await confirmation.handle({ method: 'GET', path: '/plans/plan-1/candidates', userId: 'demo-linh' });
  assert.equal(otherMember.status, 404, 'the draft is private before Save');
});

test('confirming runs phase B: pins kept, removals gone, counters carried across both phases', async () => {
  const { service, confirmation, drafts } = setup();
  await post(service, 'demo-thai', { request: trip, party: 'group' });
  const { candidates } = drafts.get('plan-1');
  const pinned = candidates[2].placeId;
  const removed = candidates[0].placeId;
  const response = await confirmation.handle({ method: 'POST', path: '/plans/plan-1/candidates/confirm', userId: 'demo-thai', body: { pinnedPlaceIds: [pinned], removedPlaceIds: [removed] } });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.phase, 'schedule-review');
  const placeIds = response.body.schedule.stops.map((stop) => stop.placeId);
  assert.ok(placeIds.includes(pinned));
  assert.ok(!placeIds.includes(removed));
  assert.ok(response.body.run.toolCalls >= 6 && response.body.run.toolCalls <= 12);
  assert.equal(response.body.run.modelCalls, 1, 'phase B places the times in code');
  assert.equal(response.body.run.limitHit, null);
  assert.equal(typeof response.body.perPersonSpendingVnd, 'number');
});

test('Save runs the backend validator with the live weather: an outdoor stop in rain is refused', async () => {
  const { service, confirmation, drafts } = setup();
  await post(service, 'demo-thai', { request: trip, party: 'group' });
  const draft = drafts.get('plan-1');
  const outdoor = draft.candidates.find((candidate) => candidate.indoorOutdoor === 'outdoor');
  assert.ok(outdoor, 'the proposal has an outdoor place');
  const confirm = await confirmation.handle({ method: 'POST', path: '/plans/plan-1/candidates/confirm', userId: 'demo-thai', body: { pinnedPlaceIds: [outdoor.placeId], removedPlaceIds: [] } });
  assert.equal(confirm.status, 200);
  const stops = confirm.body.schedule.stops;

  const rainy = setup({ weather: createWeatherTable(Array.from({ length: 24 }, (_, hour) => ({ hour: `2026-12-18T${String(hour).padStart(2, '0')}:00:00+07:00`, rainProbability: 0.9 }))) });
  const issues = await rainy.service.validateForSave({ plan: { stops }, data, budget: draft.budget, group: null, draft });
  assert.deepEqual(issues.map((issue) => issue.rule), ['rain']);
  assert.deepEqual(await service.validateForSave({ plan: { stops }, data, budget: draft.budget, group: null, draft }), []);
});

test('a solo plan takes its budget from budgetVnd', async () => {
  const { service, drafts } = setup();
  const response = await post(service, 'demo-linh', { request: trip, party: 'solo', budgetVnd: 800_000 });
  assert.equal(response.status, 201);
  const draft = drafts.get(response.body.planId);
  assert.deepEqual(draft.budget, { kind: 'individual', amountVnd: 800_000 });
  assert.equal(draft.groupId, null);
});

test('identity and caps never come from the request body', async () => {
  const { service, drafts } = setup();
  for (const body of [
    { request: { ...trip, budget: { kind: 'individual', amountVnd: 1e9 } }, party: 'solo', budgetVnd: 1 },
    { request: { ...trip, userId: 'demo-linh' }, party: 'group' },
    { request: trip, party: 'group', ownerId: 'demo-linh' },
    { request: trip, party: 'group', memberCapsVnd: [1e9, 1e9] },
    { request: trip, party: 'solo' },
    { request: trip, party: 'solo', budgetVnd: -1 },
    { request: trip, party: 'everyone' },
    { request: { ...trip, dates: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'] }, party: 'group' },
    { request: { ...trip, asOf: '2026-12-18' }, party: 'group' },
    { request: { ...trip, dates: ['2026-12-09'] }, party: 'group' }
  ]) {
    const response = await post(service, 'demo-thai', body);
    assert.equal(response.status, 422, JSON.stringify(body));
    assert.equal(response.headers['content-type'], 'application/problem+json');
  }
  assert.equal(drafts.size, 0);
});

test('a group plan needs membership and every member\'s cap', async () => {
  const { service, groups } = setup({ caps: [1_500_000, null] });
  assert.equal((await post(service, undefined, { request: trip, party: 'group' })).status, 401);
  assert.equal((await post(service, 'stranger', { request: trip, party: 'group' })).status, 404);
  const missing = await post(service, 'demo-linh', { request: trip, party: 'group' });
  assert.equal(missing.status, 409);
  assert.match(missing.body.detail, /1 member/);

  const other = groups.create({ ownerId: 'demo-vu', totalCapVnd: 1_000_000, inviteToken: 'other' });
  groups.join('other', 'demo-linh');
  const ambiguous = await post(service, 'demo-linh', { request: trip, party: 'group' });
  assert.equal(ambiguous.status, 409, 'two groups: the request must name one');
  assert.equal((await post(service, 'demo-linh', { request: trip, party: 'group', groupId: 'not-mine' })).status, 404);
  assert.equal((await post(service, 'demo-linh', { request: trip, party: 'group', groupId: other.id })).status, 409, 'that group has unset caps too');
});

test('the model sees members by label with their own interests, never account ids', async () => {
  const { service, confirmation, drafts, model } = setup();
  await post(service, 'demo-thai', { request: trip, party: 'group' });
  const { candidates } = drafts.get('plan-1');
  await confirmation.handle({ method: 'POST', path: '/plans/plan-1/candidates/confirm', userId: 'demo-thai', body: { pinnedPlaceIds: [candidates[0].placeId], removedPlaceIds: [] } });
  assert.equal(model.calls.length, 1);
  assert.deepEqual(model.calls[0].input.members.map(({ member, interests }) => [member, interests]), [['m1', ['history', 'food']], ['m2', ['cafe']]], 'group order: the owner, then demo-thai');
  for (const call of model.calls) assert.doesNotMatch(`${call.system}\n${call.prompt}\n${JSON.stringify(call.input)}`, /demo-|plan-1|@/);
});

test('a failed model call stores no draft and answers 502', async () => {
  const { service, drafts } = setup({ model: fakeModel({ fail: true }) });
  const response = await post(service, 'demo-thai', { request: trip, party: 'group' });
  assert.equal(response.status, 502);
  assert.equal(drafts.size, 0);
});

test('one plan at a time per user', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const inner = fakeModel();
  const slow = { calls: inner.calls, async generate(args) { await gate; return inner.generate(args); } };
  const { service } = setup({ model: slow });
  const first = post(service, 'demo-thai', { request: trip, party: 'group' });
  const second = await post(service, 'demo-thai', { request: trip, party: 'group' });
  assert.equal(second.status, 409);
  release();
  assert.equal((await first).status, 201);
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 201, 'the lock is released');
});

// The four test accounts are public (PA3.md), and every plan costs one model
// call, so each account may start only a few plans an hour and a day.
test('each account starts at most 5 plans an hour: the sixth gets 429 with Retry-After and reaches no model', async () => {
  let clock = Date.parse('2026-12-11T08:00:00Z');
  const model = fakeModel();
  const { service } = setup({ model, now: () => clock });
  assert.deepEqual(PLAN_QUOTA, [{ per: 'hour', max: 5, windowMs: 3_600_000 }, { per: 'day', max: 20, windowMs: 86_400_000 }]);
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 201);
    clock += 60_000;
  }
  const refused = await post(service, 'demo-thai', { request: trip, party: 'group' });
  assert.equal(refused.status, 429);
  assert.equal(refused.headers['content-type'], 'application/problem+json');
  assert.match(refused.body.type, /plan-quota-reached$/);
  assert.equal(refused.body.limit, 'hour');
  assert.equal(refused.body.max, 5);
  assert.equal(refused.headers['retry-after'], String(55 * 60), 'until the first plan of the hour leaves the window');
  assert.equal(model.calls.length, 5, 'a refused request costs no model call');
  assert.equal((await post(service, 'demo-linh', { request: trip, party: 'group' })).status, 201, 'the quota is per account');

  clock = Date.parse('2026-12-11T09:00:00Z');
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 201, 'the first plan has left the hour');
});

test('the day quota holds across hours, and failed model calls count but refused requests do not', async () => {
  let clock = Date.parse('2026-12-11T00:00:00Z');
  const failing = fakeModel({ fail: true });
  const { service } = setup({ model: failing, now: () => clock, planQuota: [{ per: 'hour', max: 2, windowMs: 3_600_000 }, { per: 'day', max: 3, windowMs: 86_400_000 }] });
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'nobody' })).status, 422);
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 502);
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 502);
  const hour = await post(service, 'demo-thai', { request: trip, party: 'group' });
  assert.equal(hour.status, 429, 'two model calls this hour, the invalid request is not one');
  assert.equal(hour.body.limit, 'hour');

  clock += 3_600_000;
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 502);
  clock += 3_600_000;
  const day = await post(service, 'demo-thai', { request: trip, party: 'group' });
  assert.equal(day.status, 429);
  assert.equal(day.body.limit, 'day');
  assert.equal(day.headers['retry-after'], String(22 * 3600), 'until the first plan of the day leaves the window');
  assert.equal(failing.calls.length, 3);
});

test('too many pins get a 422 that says how many stops fit, and the user can pin fewer', async () => {
  const { service, confirmation, drafts } = setup();
  assert.equal((await post(service, 'demo-thai', { request: trip, party: 'group' })).status, 201);
  const candidates = drafts.get('plan-1').candidates.map((candidate) => candidate.placeId);
  const confirm = (pinnedPlaceIds) => confirmation.handle({ method: 'POST', path: '/plans/plan-1/candidates/confirm', userId: 'demo-thai', body: { pinnedPlaceIds, removedPlaceIds: [] } });

  const refused = await confirm(candidates.slice(0, 6));
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.match(refused.body.type, /schedule-not-possible$/);
  assert.equal(refused.body.code, 'too-many-pins');
  assert.match(refused.body.detail, /room for \d+ stops.*Pin fewer places/);
  assert.equal(drafts.get('plan-1').phase, 'candidate-review', 'the user can still change the pins');

  const accepted = await confirm(candidates.slice(0, 2));
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  const placed = accepted.body.schedule.stops.map((stop) => stop.placeId);
  assert.ok(candidates.slice(0, 2).every((placeId) => placed.includes(placeId)));
});

test('phase B refuses a draft the caller does not own', async () => {
  const { service } = setup();
  await post(service, 'demo-thai', { request: trip, party: 'group' });
  await assert.rejects(service.buildSchedule({ planId: 'plan-1', ownerId: 'demo-linh', candidates: [], pinnedPlaceIds: [] }));
  await assert.rejects(service.buildSchedule({ planId: 'missing', ownerId: 'demo-thai', candidates: [], pinnedPlaceIds: [] }));
});

test('other routes are not the service\'s', async () => {
  const { service } = setup();
  assert.equal(await service.handle({ method: 'GET', path: '/plans', userId: 'demo-thai' }), null);
});

test('Save refuses a plan that leaves no time to ride from the start place', async () => {
  const { service, drafts } = setup();
  await post(service, 'demo-thai', { request: { ...trip, start: { placeId: 'p014' } }, party: 'group' });
  const draft = drafts.get('plan-1');
  const place = draft.candidates.find((candidate) => data.travelMinutes('p014', candidate.placeId) > 0 && data.place(candidate.placeId).opening_hours.fri[0]?.[0] <= '08:00');
  const item = data.menuOf(place.placeId)[0].item_id;
  const plan = { stops: [{ placeId: place.placeId, itemIds: [item], startAt: '2026-12-18T08:00:00+07:00', endAt: '2026-12-18T09:00:00+07:00' }] };
  const issues = await service.validateForSave({ plan, data, budget: draft.budget, group: null, draft });
  assert.ok(issues.some((issue) => issue.rule === 'travel-gap' && issue.stopIndex === 0), JSON.stringify(issues));
});

test('Save refuses a stop moved outside the requested days and hours', async () => {
  const { service, drafts } = setup();
  await post(service, 'demo-thai', { request: trip, party: 'group' });
  const draft = drafts.get('plan-1');
  const place = draft.candidates[0];
  const item = data.menuOf(place.placeId)[0].item_id;
  const outside = { stops: [{ placeId: place.placeId, itemIds: [item], startAt: '2026-12-19T10:00:00+07:00', endAt: '2026-12-19T11:00:00+07:00' }] };
  const issues = await service.validateForSave({ plan: outside, data, budget: draft.budget, group: null, draft });
  assert.ok(issues.some((issue) => issue.rule === 'trip-window'), JSON.stringify(issues));
});
