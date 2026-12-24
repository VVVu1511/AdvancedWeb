import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeature, prefix } from '../src/features/profile.mjs';

function makeContext(initial = { interests: ['history'], visitedPlaceIds: [] }) {
  let state = { ...initial };
  return {
    profiles: {
      get: () => state,
      set: (_userId, changes) => {
        state = {
          interests: changes.interests ?? state.interests,
          visitedPlaceIds: changes.visitedPlaceIds ?? state.visitedPlaceIds
        };
        return state;
      }
    },
    data: { place: (id) => (id === 'p001' ? { id: 'p001' } : null) }
  };
}

test('profile feature exports prefix and createFeature', () => {
  assert.strictEqual(prefix, '/profile');
  assert.strictEqual(typeof createFeature, 'function');
});

test('GET /profile requires authentication', () => {
  const feature = createFeature(makeContext());
  const res = feature.handle({ method: 'GET', path: '/profile', userId: null });
  assert.strictEqual(res.status, 401);
});

test('GET /profile returns current user profile', () => {
  const feature = createFeature(makeContext({ interests: ['history', 'art'], visitedPlaceIds: ['p001'] }));
  const res = feature.handle({ method: 'GET', path: '/profile', userId: 'demo-vu' });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body, { interests: ['history', 'art'], visitedPlaceIds: ['p001'] });
});

test('PUT /profile updates user interests and rejects unknown tags', () => {
  const feature = createFeature(makeContext());
  const bad = feature.handle({
    method: 'PUT',
    path: '/profile',
    userId: 'demo-vu',
    body: { interests: ['not-a-tag'] }
  });
  assert.strictEqual(bad.status, 422);

  const ok = feature.handle({
    method: 'PUT',
    path: '/profile',
    userId: 'demo-vu',
    body: { interests: ['food', 'nightlife'], visitedPlaceIds: ['p001'] }
  });
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(ok.body, { interests: ['food', 'nightlife'], visitedPlaceIds: ['p001'] });
});
