import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { GroupStore } from '../src/groups.mjs';
import { JsonMapStore } from '../src/json-map-store.mjs';

async function withStoreFile(assertion) {
  const directory = await mkdtemp(join(tmpdir(), 'pa3-store-'));
  try {
    await assertion(join(directory, 'plans.json'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('JSON map data survives creating a new store instance', async () => withStoreFile(async (filePath) => {
  const first = new JsonMapStore(filePath);
  first.set('plan-1', { phase: 'shared', nested: { value: 1 } });

  const reloaded = new JsonMapStore(filePath);
  assert.equal(reloaded.size, 1);
  assert.deepEqual(reloaded.get('plan-1'), { phase: 'shared', nested: { value: 1 } });
}));

test('candidate confirmation persists its phase and generated schedule', async () => withStoreFile(async (filePath) => {
  const groups = new GroupStore();
  const { id: groupId } = groups.create({ ownerId: 'linh', totalCapVnd: 1_000_000 });
  const drafts = new JsonMapStore(filePath);
  drafts.set('plan-1', {
    id: 'plan-1',
    ownerId: 'linh',
    groupId,
    phase: 'candidate-review',
    candidates: Array.from({ length: 8 }, (_, index) => ({
      placeId: `place-${index + 1}`,
      name: `Place ${index + 1}`,
      score: 10 - index,
      reasoning: `Checked reason ${index + 1}.`
    }))
  });
  const api = createConfirmationApi({
    groups,
    drafts,
    buildSchedule: ({ candidates }) => ({
      schedule: {
        stops: candidates.map((candidate, index) => ({
          placeId: candidate.placeId,
          itemIds: ['entry'],
          startAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:00:00+07:00`,
          endAt: `2026-12-07T${String(index + 8).padStart(2, '0')}:30:00+07:00`
        }))
      },
      run: { toolCalls: 8, repairRounds: 0, elapsedMs: 1_000, limitHit: null }
    })
  });

  const response = await api.handle({
    method: 'POST',
    path: '/plans/plan-1/candidates/confirm',
    userId: 'linh',
    body: { pinnedPlaceIds: ['place-1'], removedPlaceIds: ['place-2'] }
  });
  assert.equal(response.status, 200);

  const reloaded = new JsonMapStore(filePath).get('plan-1');
  assert.equal(reloaded.phase, 'schedule-review');
  assert.equal(reloaded.schedule.stops.some((stop) => stop.placeId === 'place-1'), true);
  assert.equal(reloaded.schedule.stops.some((stop) => stop.placeId === 'place-2'), false);
}));
