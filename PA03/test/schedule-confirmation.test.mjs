import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog, loadDataset } from '../src/catalog.mjs';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { GroupStore } from '../src/groups.mjs';

const datasetPath = fileURLToPath(new URL('../data/dataset.json', import.meta.url));
const museum = {
  stops: [{
    placeId: 'museum-1',
    itemId: 'entry',
    startAt: '2026-12-07T09:00:00.000Z',
    endAt: '2026-12-07T10:00:00.000Z'
  }]
};

async function fixture({ warning = null } = {}) {
  const groups = new GroupStore();
  const { id: groupId, inviteToken } = groups.create({
    ownerId: 'linh',
    totalCapVnd: 500_000,
    inviteToken: 'pa3-team'
  });
  groups.join(inviteToken, 'thai');
  groups.setPersonalCap(groupId, 'linh', 'linh', 200_000);
  groups.setPersonalCap(groupId, 'thai', 'thai', 200_000);
  const drafts = new Map([['plan-1', {
    id: 'plan-1',
    ownerId: 'linh',
    groupId,
    phase: 'schedule-review',
    warning,
    candidates: [],
    schedule: structuredClone(museum)
  }]]);
  const api = createConfirmationApi({
    groups,
    drafts,
    catalog: createCatalog(await loadDataset(datasetPath)),
    buildSchedule: () => structuredClone(museum)
  });
  return { api, drafts };
}

test('the owner can review the schedule and code-calculated per-person spending while members see no draft', async () => {
  const { api } = await fixture();
  const privateResponse = await api.handle({ method: 'GET', path: '/plans/plan-1', userId: 'thai' });
  assert.equal(privateResponse.status, 404);

  const ownerResponse = await api.handle({ method: 'GET', path: '/plans/plan-1', userId: 'linh' });
  assert.equal(ownerResponse.status, 200);
  assert.equal(ownerResponse.body.phase, 'schedule-review');
  assert.equal(ownerResponse.body.perPersonSpendingVnd, 60_000);
  assert.deepEqual(ownerResponse.body.schedule, museum);
});

test('the owner can edit a schedule before Save and spending is recalculated in code', async () => {
  const { api } = await fixture();
  const edited = {
    stops: [{
      placeId: 'cafe-1',
      itemId: 'coffee',
      startAt: '2026-12-07T13:30:00.000Z',
      endAt: '2026-12-07T14:30:00.000Z'
    }]
  };
  const response = await api.handle({
    method: 'PUT',
    path: '/plans/plan-1/schedule',
    userId: 'linh',
    body: edited
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.perPersonSpendingVnd, 45_000);
  assert.deepEqual(response.body.schedule, edited);
});

test('schedule edits reject null stops without replacing the reviewable draft', async () => {
  const { api, drafts } = await fixture();
  const original = structuredClone(drafts.get('plan-1').schedule);
  const response = await api.handle({
    method: 'PUT',
    path: '/plans/plan-1/schedule',
    userId: 'linh',
    body: { stops: [null] }
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.type, 'https://ai-travel-planner.example/problems/invalid-schedule-draft');
  assert.deepEqual(drafts.get('plan-1').schedule, original);

  const review = await api.handle({ method: 'GET', path: '/plans/plan-1', userId: 'linh' });
  assert.equal(review.status, 200);
  assert.deepEqual(review.body.schedule, original);
});

test('Save validates the exact edited schedule and keeps a rejected draft private', async () => {
  const { api } = await fixture();
  const closedCafe = {
    stops: [{
      placeId: 'cafe-1',
      itemId: 'coffee',
      startAt: '2026-12-07T12:30:00.000Z',
      endAt: '2026-12-07T13:00:00.000Z'
    }]
  };
  const response = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/save',
    userId: 'linh',
    body: closedCafe
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.rule, 'opening-hours');

  const stillPrivate = await api.handle({ method: 'GET', path: '/plans/plan-1', userId: 'thai' });
  assert.equal(stillPrivate.status, 404);
});

test('Save shares one schedule with group members and repeated Save is idempotent', async () => {
  const { api } = await fixture();
  const first = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'linh', body: museum });
  assert.equal(first.status, 201);
  assert.equal(first.body.phase, 'shared');

  const groupView = await api.handle({ method: 'GET', path: '/plans/plan-1', userId: 'thai' });
  assert.equal(groupView.status, 200);
  assert.equal(groupView.body.phase, 'shared');
  assert.deepEqual(groupView.body.schedule, museum);

  const differentPayload = {
    stops: [{
      placeId: 'cafe-1',
      itemId: 'tea',
      startAt: '2026-12-07T14:00:00.000Z',
      endAt: '2026-12-07T15:00:00.000Z'
    }]
  };
  const duplicate = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'linh', body: differentPayload });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.planId, first.body.planId);
  assert.deepEqual(duplicate.body.schedule, museum);
  assert.equal(api.sharedPlans.size, 1);
});

test('a group member cannot edit or Save another member draft', async () => {
  const { api } = await fixture();
  const edit = await api.handle({ method: 'PUT', path: '/plans/plan-1/schedule', userId: 'thai', body: museum });
  const save = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'thai', body: museum });
  assert.equal(edit.status, 404);
  assert.equal(save.status, 404);
});

test('a best draft carrying an agent-limit warning cannot be shared', async () => {
  const { api } = await fixture({ warning: 'The 12 tool-call limit was reached. This draft cannot be shared.' });
  const response = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'linh', body: museum });
  assert.equal(response.status, 409);
  assert.equal(response.body.type, 'https://ai-travel-planner.example/problems/limit-warning-draft');
  assert.equal(api.sharedPlans.size, 0);
});
