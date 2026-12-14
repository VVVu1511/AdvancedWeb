import assert from 'node:assert/strict';
import test from 'node:test';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { GroupStore } from '../src/groups.mjs';

function fixture({ buildSchedule } = {}) {
  const groups = new GroupStore();
  const { id: groupId, inviteToken } = groups.create({
    ownerId: 'linh',
    totalCapVnd: 2_000_000,
    inviteToken: 'pa3-team'
  });
  groups.join(inviteToken, 'thai');
  const candidates = Array.from({ length: 8 }, (_, index) => ({
    placeId: `place-${index + 1}`,
    name: `Place ${index + 1}`,
    score: 10 - index * 0.5,
    reasoning: `Matches the group's interest ${index + 1}.`,
    timeOfDay: index < 3 ? 'morning' : index < 6 ? 'afternoon' : 'evening'
  }));
  const drafts = new Map([['plan-1', {
    id: 'plan-1',
    ownerId: 'linh',
    groupId,
    candidates,
    phase: 'candidate-review'
  }]]);
  const defaultBuilder = ({ candidates: selected }) => ({
    schedule: {
      stops: selected.map((candidate, index) => ({
        placeId: candidate.placeId,
        itemIds: ['entry'],
        startAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:00:00+07:00`,
        endAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:30:00+07:00`
      }))
    },
    run: { toolCalls: 8, repairRounds: 0, elapsedMs: 1_000, limitHit: null }
  });
  return {
    api: createConfirmationApi({ groups, drafts, buildSchedule: buildSchedule ?? defaultBuilder }),
    candidates,
    drafts
  };
}

test('only the draft owner can inspect candidate scores and reasoning before confirmation', async () => {
  const { api } = fixture();
  const hidden = await api.handle({ method: 'GET', path: '/plans/plan-1/candidates', userId: 'thai' });
  assert.equal(hidden.status, 404);

  const visible = await api.handle({ method: 'GET', path: '/plans/plan-1/candidates', userId: 'linh' });
  assert.equal(visible.status, 200);
  assert.equal(visible.body.phase, 'candidate-review');
  assert.equal(visible.body.candidates.length, 8);
  assert.equal(visible.body.candidates[0].score, 10);
  assert.match(visible.body.candidates[0].reasoning, /interest/);
});

test('candidate review rejects non-finite scores before sending them to the browser', async () => {
  const { api, candidates } = fixture();
  for (const score of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    candidates[0].score = score;
    const response = await api.handle({ method: 'GET', path: '/plans/plan-1/candidates', userId: 'linh' });
    assert.equal(response.status, 422);
    assert.equal(response.body.type, 'https://ai-travel-planner.example/problems/invalid-agent-candidates');
  }
});

test('confirming candidates keeps pinned places and omits removed places from the schedule', async () => {
  let selection;
  const { api } = fixture({
    buildSchedule(input) {
      selection = input;
      return {
        schedule: {
          stops: input.candidates.map((candidate, index) => ({
            placeId: candidate.placeId,
            itemIds: ['entry'],
            startAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:00:00+07:00`,
            endAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:30:00+07:00`
          }))
        },
        run: { toolCalls: 9, repairRounds: 0, elapsedMs: 1_200, limitHit: null }
      };
    }
  });

  const response = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-1'], removedPlaceIds: ['place-2'] }
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.phase, 'schedule-review');
  assert.deepEqual(selection.pinnedPlaceIds, ['place-1']);
  assert.equal(selection.candidates.some((candidate) => candidate.placeId === 'place-2'), false);
  assert.equal(response.body.schedule.stops.some((stop) => stop.placeId === 'place-1'), true);
  assert.equal(response.body.schedule.stops.some((stop) => stop.placeId === 'place-2'), false);
});

test('candidate confirmation rejects conflicting or unknown decisions', async () => {
  const { api } = fixture();
  const conflict = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-1'], removedPlaceIds: ['place-1'] }
  });
  assert.equal(conflict.status, 422);
  assert.equal(conflict.body.type, 'https://ai-travel-planner.example/problems/invalid-candidate-selection');

  const unknown = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['invented-place'], removedPlaceIds: [] }
  });
  assert.equal(unknown.status, 422);
});

test('the backend refuses an agent schedule that ignores a pin or restores a removal', async () => {
  const { api } = fixture({
    buildSchedule() {
      return {
        schedule: {
          stops: [{
            placeId: 'place-2',
            itemIds: ['entry'],
            startAt: '2026-12-07T08:00:00+07:00',
            endAt: '2026-12-07T08:30:00+07:00'
          }]
        },
        run: { toolCalls: 9, repairRounds: 1, elapsedMs: 1_500, limitHit: null }
      };
    }
  });
  const response = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-1'], removedPlaceIds: ['place-2'] }
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.rule, 'selection');
});

test('a late confirmation cannot overwrite the winning schedule or later manual edits', async () => {
  const pendingBuilds = [];
  const { api, drafts } = fixture({
    buildSchedule(input) {
      return new Promise((resolve) => pendingBuilds.push({ input, resolve }));
    }
  });
  const buildResult = ({ candidates }) => ({
    schedule: {
      stops: candidates.map((candidate, index) => ({
        placeId: candidate.placeId,
        itemIds: ['entry'],
        startAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:00:00+07:00`,
        endAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:30:00+07:00`
      }))
    },
    run: { toolCalls: 10, repairRounds: 0, elapsedMs: 2_000, limitHit: null }
  });

  const firstRequest = api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-1'], removedPlaceIds: ['place-2'] }
  });
  const staleRequest = api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-3'], removedPlaceIds: ['place-4'] }
  });
  assert.equal(pendingBuilds.length, 2);

  pendingBuilds[0].resolve(buildResult(pendingBuilds[0].input));
  assert.equal((await firstRequest).status, 200);
  const manualEdit = {
    stops: [{
      placeId: 'place-1',
      itemIds: ['manual-item'],
      startAt: '2026-12-07T18:00:00+07:00',
      endAt: '2026-12-07T19:00:00+07:00'
    }]
  };
  assert.equal((await api.handle({
    method: 'PUT',
    path: '/plans/plan-1/schedule',
    userId: 'linh',
    body: manualEdit
  })).status, 200);

  pendingBuilds[1].resolve(buildResult(pendingBuilds[1].input));
  const staleResponse = await staleRequest;
  assert.equal(staleResponse.status, 409);
  assert.equal(staleResponse.body.type, 'https://ai-travel-planner.example/problems/candidate-review-complete');
  assert.deepEqual(drafts.get('plan-1').schedule, manualEdit);
});

test('a phase B limit warning is shown and stored with the draft', async () => {
  const { api, drafts } = fixture({
    buildSchedule({ candidates }) {
      return {
        schedule: {
          stops: candidates.map((candidate, index) => ({
            placeId: candidate.placeId,
            itemIds: ['entry'],
            startAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:00:00+07:00`,
            endAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:30:00+07:00`
          }))
        },
        run: { toolCalls: 12, repairRounds: 1, elapsedMs: 5_000, limitHit: 'tool-calls' }
      };
    }
  });
  const response = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-1'], removedPlaceIds: ['place-2'] }
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.run.limitHit, 'tool-calls');
  assert.match(response.body.warning, /tool-call limit/i);
  assert.equal(drafts.get('plan-1').run.limitHit, 'tool-calls');
});

test('a draft stopped by the 90-second limit keeps its best schedule and its warning', async () => {
  // The agent stops at the first check after 90 seconds, so the measured time
  // of a run that hit the time limit can be a few milliseconds over it.
  const stopped = (run) => fixture({
    buildSchedule({ candidates }) {
      return {
        schedule: { stops: [{ placeId: candidates[0].placeId, itemIds: ['entry'], startAt: '2026-12-07T08:00:00+07:00', endAt: '2026-12-07T08:30:00+07:00' }] },
        run
      };
    }
  });
  const body = { pinnedPlaceIds: [], removedPlaceIds: [] };
  const timed = stopped({ toolCalls: 9, repairRounds: 1, elapsedMs: 90_004, limitHit: 'time' });
  const response = await timed.api.handle({ method: 'POST', path: '/plans/plan-1/candidates/confirm', userId: 'linh', body });
  assert.equal(response.status, 200);
  assert.match(response.body.warning, /90-second limit/);

  const unflagged = stopped({ toolCalls: 9, repairRounds: 1, elapsedMs: 90_004, limitHit: null });
  const refused = await unflagged.api.handle({ method: 'POST', path: '/plans/plan-1/candidates/confirm', userId: 'linh', body });
  assert.equal(refused.status, 502, 'a run over 90 seconds must say it hit the time limit');
});
