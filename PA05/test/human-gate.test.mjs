import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPa3Application } from '../src/application.mjs';
import { TOOL_DEFINITIONS, TOOL_NAMES } from '../src/agent-tools.mjs';
import { GroupStore } from '../src/groups.mjs';
import { createHttpServer } from '../src/http.mjs';
import { loadPlaceData } from '../src/place-data.mjs';

// PA#4 criterion 4, the human gate. Every test below is a direct request over
// HTTP to the composed application with a real session cookie, the real place
// data and the real backend validator: no screen is involved, so nothing the
// browser hides can be the reason a request fails. The two gates are the
// confirmation of the place list and Save. Until both have passed, the
// schedule belongs to its owner alone.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));

const accounts = [
  { userId: 'linh', email: 'linh@example.test', password: 'PA4-gate-owner-1' },
  { userId: 'thai', email: 'thai@example.test', password: 'PA4-gate-member-2' },
  { userId: 'vu', email: 'vu@example.test', password: 'PA4-gate-member-3' },
  { userId: 'khach', email: 'khach@example.test', password: 'PA4-gate-outsider-4' }
];

const LOWEST_CAP_VND = 50_000;
// p001's cheapest ticket costs 60,000 and its free ticket 0; it is open from
// 07:30 to 17:30 on Friday 2026-12-11.
const free = { placeId: 'p001', itemIds: ['p001-m3'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T11:00:00+07:00' };
const overLowestCap = { placeId: 'p001', itemIds: ['p001-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T11:00:00+07:00' };
const closed = { placeId: 'p001', itemIds: ['p001-m3'], startAt: '2026-12-11T05:00:00+07:00', endAt: '2026-12-11T06:30:00+07:00' };

function candidates() {
  return Array.from({ length: 8 }, (_, index) => ({
    placeId: `p00${index + 1}`,
    name: `Secret place ${index + 1}`,
    score: 9 - index * 0.5,
    reasoning: `Secret reasoning ${index + 1}.`,
    timeOfDay: 'morning'
  }));
}

async function withApp(assertion, extra = {}) {
  const groups = new GroupStore();
  const { id: groupId, inviteToken } = groups.create({ ownerId: 'linh', totalCapVnd: 3_000_000 });
  groups.join(inviteToken, 'thai');
  groups.join(inviteToken, 'vu');
  groups.setPersonalCap(groupId, 'linh', 'linh', LOWEST_CAP_VND);
  groups.setPersonalCap(groupId, 'thai', 'thai', 1_000_000);
  groups.setPersonalCap(groupId, 'vu', 'vu', 1_000_000);
  // The stranger has a group of their own; it must stay invisible to the others.
  const strangerGroup = groups.create({ ownerId: 'khach', totalCapVnd: 900_000 });

  const build = { calls: 0 };
  const drafts = new Map([
    ['plan-review', { id: 'plan-review', ownerId: 'linh', groupId, phase: 'candidate-review', candidates: candidates(), run: { toolCalls: 8, repairRounds: 0, elapsedMs: 1_000, limitHit: null } }],
    ['plan-schedule', { id: 'plan-schedule', ownerId: 'linh', groupId, phase: 'schedule-review', candidates: candidates(), selection: { pinnedPlaceIds: [], removedPlaceIds: [] }, schedule: { stops: [free] }, run: { toolCalls: 9, repairRounds: 0, elapsedMs: 1_200, limitHit: null } }]
  ]);
  const sharedPlans = new Map();
  const application = createPa3Application({
    accounts,
    groups,
    drafts,
    sharedPlans,
    data,
    buildSchedule: () => {
      build.calls += 1;
      return { schedule: { stops: [free] }, run: { toolCalls: 9, repairRounds: 0, elapsedMs: 1_200, limitHit: null } };
    },
    secureCookies: false,
    ...extra
  });
  const server = createHttpServer(application.app, { authenticate: application.authenticate });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const cookies = {};
  for (const account of accounts) {
    const response = await fetch(`${url}/session/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password }) });
    cookies[account.userId] = response.headers.get('set-cookie').split(';')[0];
  }
  const call = (method, path, as, body) => fetch(`${url}${path}`, {
    method,
    headers: { ...(as ? { cookie: cookies[as] } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  try {
    await assertion({ call, drafts, sharedPlans, build, groupId, strangerGroupId: strangerGroup.id });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

const rule = async (response) => (await response.json()).rule;

test('before the place list is confirmed, no schedule exists: edit and Save answer 409, reading answers 404 and nothing is built', async () => withApp(async ({ call, sharedPlans, build }) => {
  assert.equal((await call('PUT', '/plans/plan-review/schedule', 'linh', { stops: [free] })).status, 409);
  assert.equal((await call('POST', '/plans/plan-review/save', 'linh', { stops: [free] })).status, 409);
  assert.equal((await call('GET', '/plans/plan-review', 'linh')).status, 404);
  assert.equal(build.calls, 0, 'the schedule is built only by the confirmation request');
  assert.equal(sharedPlans.size, 0);
}));

test('the schedule is built by the owner confirming the list, and only once', async () => withApp(async ({ call, build }) => {
  assert.equal((await call('POST', '/plans/plan-review/candidates/confirm', 'thai', { pinnedPlaceIds: [], removedPlaceIds: [] })).status, 404, 'a member cannot confirm the owner\'s list');
  assert.equal((await call('POST', '/plans/plan-review/candidates/confirm', 'khach', { pinnedPlaceIds: [], removedPlaceIds: [] })).status, 404);
  assert.equal((await call('POST', '/plans/plan-review/candidates/confirm', undefined, { pinnedPlaceIds: [], removedPlaceIds: [] })).status, 401);
  assert.equal(build.calls, 0);

  const confirmed = await call('POST', '/plans/plan-review/candidates/confirm', 'linh', { pinnedPlaceIds: [], removedPlaceIds: [] });
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).phase, 'schedule-review');
  assert.equal(build.calls, 1);
  assert.equal((await call('POST', '/plans/plan-review/candidates/confirm', 'linh', { pinnedPlaceIds: [], removedPlaceIds: [] })).status, 409, 'a second confirmation builds nothing');
  assert.equal(build.calls, 1);
}));

test('Save is refused when the backend validator rejects the schedule, and the draft stays private', async () => withApp(async ({ call, sharedPlans, drafts }) => {
  const rejected = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [closed] });
  assert.equal(rejected.status, 422);
  assert.equal(await rule(rejected), 'opening-hours');
  assert.equal(sharedPlans.size, 0);
  assert.equal(drafts.get('plan-schedule').phase, 'schedule-review');
  assert.equal((await call('GET', '/plans/plan-schedule', 'thai')).status, 404, 'a rejected Save shares nothing');
}));

test('Save refuses a person outside the group, another member, and a request with no session', async () => withApp(async ({ call, sharedPlans }) => {
  assert.equal((await call('POST', '/plans/plan-schedule/save', undefined, { stops: [free] })).status, 401);
  assert.equal((await call('POST', '/plans/plan-schedule/save', 'khach', { stops: [free] })).status, 404);
  assert.equal((await call('POST', '/plans/plan-schedule/save', 'thai', { stops: [free] })).status, 404);
  assert.equal((await call('POST', '/plans/plan-schedule/save', 'vu', { stops: [free] })).status, 404);
  assert.equal(sharedPlans.size, 0);
}));

test('editing a schedule is also owner-only and needs a session', async () => withApp(async ({ call, drafts }) => {
  assert.equal((await call('PUT', '/plans/plan-schedule/schedule', undefined, { stops: [closed] })).status, 401);
  assert.equal((await call('PUT', '/plans/plan-schedule/schedule', 'thai', { stops: [closed] })).status, 404);
  assert.equal((await call('PUT', '/plans/plan-schedule/schedule', 'khach', { stops: [closed] })).status, 404);
  assert.deepEqual(drafts.get('plan-schedule').schedule.stops, [free]);
}));

test('a schedule the user edited above the lowest member cap is rejected at Save with 422 and rule spending', async () => withApp(async ({ call, sharedPlans, drafts }) => {
  const edit = await call('PUT', '/plans/plan-schedule/schedule', 'linh', { stops: [overLowestCap] });
  assert.equal(edit.status, 200, 'the edit itself is allowed: the user may draft anything well-formed');
  assert.equal((await edit.json()).spending.issues[0].rule, 'spending', 'the review already shows the violation');

  const save = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [overLowestCap] });
  assert.equal(save.status, 422);
  assert.equal(await rule(save), 'spending');
  assert.equal(sharedPlans.size, 0);
  assert.equal(drafts.get('plan-schedule').phase, 'schedule-review');
  assert.equal((await call('GET', '/plans/plan-schedule', 'thai')).status, 404);
}));

test('Save validates the body it receives, not the draft it saved earlier', async () => withApp(async ({ call, sharedPlans }) => {
  assert.equal((await call('PUT', '/plans/plan-schedule/schedule', 'linh', { stops: [free] })).status, 200);
  const save = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [overLowestCap] });
  assert.equal(save.status, 422);
  assert.equal(await rule(save), 'spending');
  assert.equal(sharedPlans.size, 0);
}));

test('a Save body cannot carry its own caps, owner or total: unknown fields are 422 and nothing is shared', async () => withApp(async ({ call, sharedPlans }) => {
  for (const extra of [{ budget: { kind: 'individual', amountVnd: 99_000_000 } }, { memberCapsVnd: [99_000_000] }, { totalVnd: 99_000_000 }, { ownerId: 'thai' }, { spendingCapVnd: 99_000_000 }]) {
    const save = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [overLowestCap], ...extra });
    assert.equal(save.status, 422, JSON.stringify(extra));
    assert.equal(await rule(save), 'schema');
  }
  assert.equal(sharedPlans.size, 0);
}));

test('no read route shows a member another member\'s draft before Save, and none answers without a session', async () => withApp(async ({ call, groupId, strangerGroupId }) => {
  const draftRoutes = ['/plans/plan-review', '/plans/plan-review/candidates', '/plans/plan-schedule', '/plans/plan-schedule/candidates'];
  for (const route of draftRoutes) {
    assert.equal((await call('GET', route, undefined)).status, 401, `${route} without a session`);
    for (const user of ['thai', 'vu', 'khach']) {
      const response = await call('GET', route, user);
      assert.equal(response.status, 404, `${route} as ${user}`);
      const text = await response.text();
      assert.doesNotMatch(text, /Secret|p001|stops/, `${route} as ${user} leaks nothing of the draft`);
    }
  }
  assert.equal((await call('GET', '/plans/plan-schedule', 'linh')).status, 200, 'the owner reads their own schedule');
  // The group routes: a member sees the group, anyone else sees nothing.
  assert.equal((await call('GET', `/groups/${groupId}`, 'thai')).status, 200);
  assert.equal((await call('GET', `/groups/${groupId}`, 'khach')).status, 404);
  assert.equal((await call('GET', `/groups/${strangerGroupId}`, 'thai')).status, 404);
  assert.equal((await call('GET', `/groups/${groupId}`, undefined)).status, 401);
  for (const user of ['thai', 'vu', 'khach']) {
    const listed = await (await call('GET', '/groups', user)).json();
    assert.equal(listed.groups.some((group) => group.id === 'plan-schedule'), false);
  }
}));

test('after a valid Save the group reads the plan, an outsider still cannot, and saving again returns the same plan', async () => withApp(async ({ call, sharedPlans }) => {
  const first = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [free] });
  assert.equal(first.status, 201);
  assert.equal(sharedPlans.size, 1);
  assert.equal((await call('GET', '/plans/plan-schedule', 'thai')).status, 200);
  assert.equal((await call('GET', '/plans/plan-schedule', 'vu')).status, 200);
  assert.equal((await call('GET', '/plans/plan-schedule', 'khach')).status, 404);
  assert.equal((await call('GET', '/plans/plan-schedule', undefined)).status, 401);
  const again = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [free] });
  assert.equal(again.status, 200);
  assert.deepEqual((await again.json()).schedule, (await first.json()).schedule);
  assert.equal(sharedPlans.size, 1);
  assert.equal((await call('POST', '/plans/plan-schedule/save', 'thai', { stops: [free] })).status, 404, 'a member cannot save over the owner\'s plan');
}));

test('a draft carrying an agent-limit warning cannot be saved even with a valid schedule', async () => withApp(async ({ call, drafts, sharedPlans }) => {
  drafts.get('plan-schedule').run = { toolCalls: 12, repairRounds: 0, elapsedMs: 5_000, limitHit: 'tool-calls' };
  const save = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [free] });
  assert.equal(save.status, 409);
  assert.equal(await rule(save), 'limit-warning');
  assert.equal(sharedPlans.size, 0);
}));

test('the agent has no tool that writes, shares or pays: seven read-only tools, none of them touches a plan or a group', () => {
  assert.deepEqual([...TOOL_NAMES], ['get_profile', 'search_places', 'get_menu', 'get_travel_time', 'get_weather', 'compute_cost', 'validate_plan']);
  assert.deepEqual(Object.keys(TOOL_DEFINITIONS).sort(), [...TOOL_NAMES].sort(), 'no tool is defined that is not listed');
  assert.ok(TOOL_NAMES.every((name) => !/save|share|write|update|delete|create|send|pay|book|buy|confirm|invite|set_/i.test(name)));
  for (const name of TOOL_NAMES) assert.match(name, /^(get|search|compute|validate)_/, `${name} only reads or computes`);
});

// Two layers hold the lowest cap at Save: the API adds up the schedule itself,
// and the backend validator checks the same cap again. A test with the real
// validator cannot tell which one refused, so here the validator is replaced
// by one that accepts everything: the API's own check must still refuse.
test('Save checks the lowest cap in the API itself, even when the backend validator accepts everything', async () => withApp(async ({ call, sharedPlans }) => {
  const save = await call('POST', '/plans/plan-schedule/save', 'linh', { stops: [overLowestCap] });
  assert.equal(save.status, 422);
  assert.equal(await rule(save), 'spending');
  assert.equal(sharedPlans.size, 0);
}, { validateForSave: async () => [] }));
