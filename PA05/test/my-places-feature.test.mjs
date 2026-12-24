import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeature, prefix } from '../src/features/my-places.mjs';

function makeContext() {
  const stores = new Map();
  let profile = { interests: ['food'], visitedPlaceIds: [] };
  return {
    profiles: {
      get: () => profile,
      set: (_userId, changes) => {
        profile = { ...profile, ...changes };
        return profile;
      }
    },
    store: (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return stores.get(name);
    },
    data: { place: (id) => (id === 'p001' || id === 'p002' ? { id } : null) }
  };
}

test('my-places feature exports prefix and createFeature', () => {
  assert.strictEqual(prefix, '/my-places');
  assert.strictEqual(typeof createFeature, 'function');
});

test('GET /my-places requires authentication', () => {
  const feature = createFeature(makeContext());
  const res = feature.handle({ method: 'GET', path: '/my-places', userId: null });
  assert.strictEqual(res.status, 401);
});

test('PUT /my-places updates wantToGoIds and visitedPlaceIds', () => {
  const feature = createFeature(makeContext());
  const res = feature.handle({
    method: 'PUT',
    path: '/my-places',
    userId: 'demo-vu',
    body: { wantToGoIds: ['p001'], visitedPlaceIds: ['p002'] }
  });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.wantToGoIds, ['p001']);
  assert.deepStrictEqual(res.body.visitedPlaceIds, ['p002']);

  const bad = feature.handle({
    method: 'PUT',
    path: '/my-places',
    userId: 'demo-vu',
    body: { visitedPlaceIds: ['unknown-place'] }
  });
  assert.strictEqual(bad.status, 422);
});
