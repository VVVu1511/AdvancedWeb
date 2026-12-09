import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { GroupStore } from '../src/groups.mjs';
import { loadPlaceData } from '../src/place-data.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const museum = {
  stops: [{
    placeId: 'f01',
    itemIds: ['f01-m1'],
    startAt: '2026-12-11T09:00:00+07:00',
    endAt: '2026-12-11T10:00:00+07:00'
  }]
};

async function fixture({ run = { toolCalls: 8, repairRounds: 0, elapsedMs: 1_000, limitHit: null } } = {}) {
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
    run,
    budget: { kind: 'group', totalVnd: 500_000, memberCapsVnd: [200_000, 200_000] },
    candidates: [
      { placeId: 'f01', name: 'Fixture Museum', score: 9, reasoning: 'Checked museum.' },
      { placeId: 'f02', name: 'Fixture Cafe', score: 8, reasoning: 'Checked cafe.' },
      { placeId: 'f03', name: 'Fixture Park', score: 7, reasoning: 'Checked park.' }
    ],
    schedule: structuredClone(museum)
  }]]);
  const api = createConfirmationApi({
    groups,
    drafts,
    data,
    buildSchedule: () => ({ schedule: structuredClone(museum), run }),
    validateForSave: ({ plan }) => plan.stops.some((stop) => stop.startAt.includes('12:30'))
      ? [{ rule: 'opening-hours', detail: 'The stop is closed.' }]
      : []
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
  assert.equal(ownerResponse.body.spending.groupTotalVnd, 120_000);
  assert.equal(ownerResponse.body.spending.perPersonLimitVnd, 200_000);
  assert.equal(ownerResponse.body.spending.groupTotalLimitVnd, 500_000);
  assert.deepEqual(ownerResponse.body.spending.perStop, [{ placeId: 'f01', itemIds: ['f01-m1'], perPersonVnd: 60_000 }]);
  assert.deepEqual(ownerResponse.body.placeOptions[0], {
    placeId: 'f01',
    name: 'Fixture Museum',
    menu: [
      { itemId: 'f01-m1', name: 'Adult ticket', priceVnd: 60_000 },
      { itemId: 'f01-m2', name: 'Student ticket', priceVnd: 30_000 }
    ]
  });
  assert.deepEqual(ownerResponse.body.schedule, museum);
});

test('the owner can edit a schedule before Save and spending is recalculated in code', async () => {
  const { api } = await fixture();
  const edited = {
    stops: [{
      placeId: 'f02',
      itemIds: ['f02-m2'],
      startAt: '2026-12-11T13:30:00+07:00',
      endAt: '2026-12-11T14:30:00+07:00'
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
      placeId: 'f02',
      itemIds: ['f02-m2'],
      startAt: '2026-12-11T12:30:00+07:00',
      endAt: '2026-12-11T13:00:00+07:00'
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
      placeId: 'f02',
      itemIds: ['f02-m1'],
      startAt: '2026-12-11T14:00:00+07:00',
      endAt: '2026-12-11T15:00:00+07:00'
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
  const { api } = await fixture({ run: { toolCalls: 12, repairRounds: 1, elapsedMs: 5_000, limitHit: 'tool-calls' } });
  const response = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'linh', body: museum });
  assert.equal(response.status, 409);
  assert.equal(response.body.rule, 'limit-warning');
  assert.equal(api.sharedPlans.size, 0);
});

test('manual edits and Save enforce the confirmed pins and removals', async () => {
  const { api, drafts } = await fixture();
  drafts.get('plan-1').selection = { pinnedPlaceIds: ['f01'], removedPlaceIds: ['f02'] };
  const removedPlace = {
    stops: [{
      placeId: 'f02',
      itemIds: ['f02-m2'],
      startAt: '2026-12-11T13:30:00+07:00',
      endAt: '2026-12-11T14:30:00+07:00'
    }]
  };

  const edit = await api.handle({ method: 'PUT', path: '/plans/plan-1/schedule', userId: 'linh', body: removedPlace });
  assert.equal(edit.status, 422);
  assert.equal(edit.body.rule, 'selection');

  const save = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'linh', body: removedPlace });
  assert.equal(save.status, 422);
  assert.equal(save.body.rule, 'selection');
  assert.equal(api.sharedPlans.size, 0);
});

test('Save refuses a schedule that omits a pinned place', async () => {
  const { api, drafts } = await fixture();
  drafts.get('plan-1').selection = { pinnedPlaceIds: ['f01'], removedPlaceIds: [] };
  const missingPin = {
    stops: [{
      placeId: 'f03',
      itemIds: ['f03-m1'],
      startAt: '2026-12-11T10:30:00+07:00',
      endAt: '2026-12-11T11:30:00+07:00'
    }]
  };
  const response = await api.handle({ method: 'POST', path: '/plans/plan-1/save', userId: 'linh', body: missingPin });
  assert.equal(response.status, 422);
  assert.equal(response.body.rule, 'selection');
  assert.equal(api.sharedPlans.size, 0);
});

test('manual edits use the strict itemIds schedule shape', async () => {
  const { api } = await fixture();
  const legacy = {
    stops: [{
      placeId: 'f01',
      itemId: 'f01-m1',
      startAt: '2026-12-11T09:00:00+07:00',
      endAt: '2026-12-11T10:00:00+07:00'
    }]
  };
  const response = await api.handle({ method: 'PUT', path: '/plans/plan-1/schedule', userId: 'linh', body: legacy });
  assert.equal(response.status, 422);
  assert.equal(response.body.rule, 'schema');
  assert.match(response.body.detail, /itemIds/);
});

test('several selected items are summed once through the shared spending contract', async () => {
  const { api } = await fixture();
  const schedule = {
    stops: [{
      placeId: 'f02',
      itemIds: ['f02-m2', 'f02-m3'],
      startAt: '2026-12-11T13:30:00+07:00',
      endAt: '2026-12-11T14:30:00+07:00'
    }]
  };
  const response = await api.handle({ method: 'PUT', path: '/plans/plan-1/schedule', userId: 'linh', body: schedule });
  assert.equal(response.status, 200);
  assert.equal(response.body.perPersonSpendingVnd, 95_000);
  assert.equal(response.body.spending.groupTotalVnd, 190_000);
  assert.deepEqual(response.body.spending.perStop, [{ placeId: 'f02', itemIds: ['f02-m2', 'f02-m3'], perPersonVnd: 95_000 }]);
});

test('an individual draft reviews and shares without a group', async () => {
  const groups = new GroupStore();
  const drafts = new Map([['solo-1', {
    id: 'solo-1',
    ownerId: 'linh',
    groupId: null,
    phase: 'schedule-review',
    run: { toolCalls: 8, repairRounds: 0, elapsedMs: 1_000, limitHit: null },
    budget: { kind: 'individual', amountVnd: 60_000 },
    schedule: structuredClone(museum)
  }]]);
  const api = createConfirmationApi({
    groups,
    drafts,
    data,
    buildSchedule: () => ({ schedule: structuredClone(museum), run: drafts.get('solo-1').run }),
    validateForSave: () => []
  });

  const review = await api.handle({ method: 'GET', path: '/plans/solo-1', userId: 'linh' });
  assert.equal(review.status, 200);
  assert.equal(review.body.spending.partySize, 1);
  assert.equal(review.body.spending.perPersonVnd, 60_000);
  assert.equal(review.body.spending.groupTotalVnd, 60_000);

  const saved = await api.handle({ method: 'POST', path: '/plans/solo-1/save', userId: 'linh', body: museum });
  assert.equal(saved.status, 201);
  assert.equal((await api.handle({ method: 'GET', path: '/plans/solo-1', userId: 'linh' })).status, 200);
});
