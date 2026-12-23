import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { createFeature as createManualPlans } from '../src/features/manual-plans.mjs';
import { GroupStore } from '../src/groups.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createRunRegistry } from '../src/run-registry.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const schedule = (end = '2027-01-08T10:00:00+07:00') => ({ stops: [{ placeId: 'f01', itemIds: ['f01-m1'], startAt: '2027-01-08T09:00:00+07:00', endAt: end }] });
const request = { dates: ['2027-01-08'], dayStart: '08:00', dayEnd: '21:00', start: { placeId: 'f03' } };

function setup() {
  const groups = new GroupStore();
  const made = groups.create({ ownerId: 'owner', totalCapVnd: 2_000_000, inviteToken: 'join' });
  groups.setPersonalCap(made.id, 'owner', 'owner', 1_000_000);
  groups.join('join', 'member');
  groups.setPersonalCap(made.id, 'member', 'member', 900_000);
  const drafts = new Map();
  const sharedPlans = new Map();
  const events = createEventLog({ now: () => 2_000, write: () => {} });
  const runs = createRunRegistry({ drafts, events, now: () => 1_000, newId: () => 'manual-1' });
  return { groups, groupId: made.id, drafts, sharedPlans, events, runs };
}

test('L2: an opened manual run creates a private empty schedule with every checked place available', async () => {
  const context = setup();
  context.runs.open('owner', 'manual', 'r01');
  const feature = createManualPlans({ ...context, data, now: () => Date.parse('2026-12-23T00:00:00+07:00') });
  const created = feature.handle({ method: 'POST', path: '/manual-plans', userId: 'owner', body: { runId: 'manual-1', party: 'group', groupId: context.groupId, request } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.deepEqual(context.drafts.get('manual-1').schedule, { stops: [] });
  assert.equal(context.drafts.get('manual-1').mode, 'manual');
  assert.deepEqual(context.drafts.get('manual-1').start, { placeId: 'f03' });

  const confirmation = createConfirmationApi({ ...context, data, buildSchedule: async () => null, validateForSave: () => [] });
  const review = await confirmation.handle({ method: 'GET', path: '/plans/manual-1', userId: 'owner' });
  assert.equal(review.status, 200);
  assert.equal(review.body.placeOptions.length, data.eligiblePlaces().length);
  assert.equal(review.body.mode, 'manual');
});

test('L2: a manual plan cannot use another user, another mode, client caps or an invalid trip', () => {
  const context = setup();
  context.runs.open('owner', 'manual');
  const feature = createManualPlans({ ...context, data });
  const post = (userId, body) => feature.handle({ method: 'POST', path: '/manual-plans', userId, body: { runId: 'manual-1', party: 'solo', budgetVnd: 500_000, request, ...body } });
  assert.equal(post('member').status, 422);
  assert.equal(post('owner', { request: { ...request, budget: { kind: 'individual', amountVnd: 1 } } }).status, 422);
  assert.equal(post('owner', { request: { ...request, start: { placeId: 'invented' } } }).status, 422);
  assert.equal(context.drafts.size, 0);
});

test('L3/L4: a saved group plan is versioned, members edit it, and stale edits return the latest version', async () => {
  const context = setup();
  context.runs.open('owner', 'manual');
  createManualPlans({ ...context, data }).handle({ method: 'POST', path: '/manual-plans', userId: 'owner', body: { runId: 'manual-1', party: 'group', groupId: context.groupId, request } });
  const api = createConfirmationApi({ ...context, data, buildSchedule: async () => null, validateForSave: () => [], now: () => 5_000 });
  await api.handle({ method: 'PUT', path: '/plans/manual-1/schedule', userId: 'owner', body: schedule() });
  const saved = await api.handle({ method: 'POST', path: '/plans/manual-1/save', userId: 'owner', body: schedule() });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal(saved.body.version, 1);

  const memberView = await api.handle({ method: 'GET', path: '/plans/manual-1', userId: 'member' });
  assert.equal(memberView.status, 200);
  const editedSchedule = schedule('2027-01-08T10:30:00+07:00');
  const edited = await api.handle({ method: 'PUT', path: '/plans/manual-1/schedule', userId: 'member', body: { baseVersion: 1, schedule: editedSchedule } });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.version, 2);
  assert.deepEqual(edited.body.schedule, editedSchedule);

  const stale = await api.handle({ method: 'PUT', path: '/plans/manual-1/schedule', userId: 'owner', body: { baseVersion: 1, schedule: schedule() } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.currentVersion, 2);
  assert.deepEqual(stale.body.current.schedule, editedSchedule);
  assert.deepEqual(context.events.query({ id: 'manual-1' }).map((entry) => entry.event), ['run.opened', 'plan.edited', 'plan.saved', 'plan.edited', 'plan.conflict']);
  assert.equal(context.events.query({ event: 'plan.saved' })[0].sinceOpenedMs, 4_000);
});

test('L4: refused saves and candidate confirmation write the agreed event fields', async () => {
  const context = setup();
  const candidates = ['f01', 'f02', 'f03', 'f04', 'f05', 'x06', 'x07', 'x08'].map((placeId) => ({ placeId, name: placeId, score: 5, reasoning: 'It fits.' }));
  context.drafts.set('agent-1', { id: 'agent-1', ownerId: 'owner', groupId: context.groupId, phase: 'candidate-review', budget: { kind: 'group', totalVnd: 2_000_000, memberCapsVnd: [1_000_000, 900_000] }, candidates, run: { toolCalls: 1, repairRounds: 0, elapsedMs: 1, limitHit: null } });
  const api = createConfirmationApi({ ...context, data, buildSchedule: async () => ({ schedule: schedule(), run: { toolCalls: 2, repairRounds: 0, elapsedMs: 2, limitHit: null } }), validateForSave: () => [] });
  const confirmed = await api.handle({ method: 'POST', path: '/plans/agent-1/candidates/confirm', userId: 'owner', body: { pinnedPlaceIds: [candidates[0].placeId], removedPlaceIds: [candidates[1].placeId] } });
  assert.equal(confirmed.status, 200);
  const refused = await api.handle({ method: 'POST', path: '/plans/agent-1/save', userId: 'owner', body: { stops: [] } });
  assert.equal(refused.status, 422);
  assert.deepEqual(context.events.query({ event: 'candidates.confirmed' }).map(({ pinned, removed }) => ({ pinned, removed })), [{ pinned: 1, removed: 1 }]);
  assert.equal(context.events.query({ event: 'plan.save-refused' })[0].rule, 'schema');
});

test('L3: concurrent edits from one base version have exactly one winner', async () => {
  const context = setup();
  context.sharedPlans.set('shared-1', {
    id: 'shared-1', ownerId: 'owner', groupId: context.groupId, mode: 'manual',
    budget: { kind: 'group', totalVnd: 2_000_000, memberCapsVnd: [1_000_000, 900_000] },
    request, schedule: schedule(), spending: null, version: 1, editCount: 0
  });
  let releaseFirst;
  let entered = 0;
  const firstWaiting = new Promise((resolve) => { releaseFirst = resolve; });
  let letFirstFinish;
  const firstMayFinish = new Promise((resolve) => { letFirstFinish = resolve; });
  const api = createConfirmationApi({
    ...context, data, buildSchedule: async () => null,
    validateForSave: async () => {
      entered += 1;
      if (entered === 1) { releaseFirst(); await firstMayFinish; }
      return [];
    }
  });
  const first = api.handle({ method: 'PUT', path: '/plans/shared-1/schedule', userId: 'owner', body: { baseVersion: 1, schedule: schedule('2027-01-08T10:15:00+07:00') } });
  await firstWaiting;
  const second = await api.handle({ method: 'PUT', path: '/plans/shared-1/schedule', userId: 'member', body: { baseVersion: 1, schedule: schedule('2027-01-08T10:30:00+07:00') } });
  letFirstFinish();
  const lateFirst = await first;
  assert.equal(second.status, 200);
  assert.equal(lateFirst.status, 409);
  assert.equal(context.sharedPlans.get('shared-1').version, 2);
  assert.deepEqual(context.sharedPlans.get('shared-1').schedule, second.body.schedule);
});
