import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeature, prefix } from '../src/features/reviews.mjs';

function makeContext(visitedPlaceIds = []) {
  const stores = new Map();
  return {
    profiles: {
      get: () => ({ interests: ['food'], visitedPlaceIds })
    },
    store: (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return stores.get(name);
    },
    data: { place: (id) => (id === 'p001' ? { id: 'p001' } : null) }
  };
}

test('reviews feature exports prefix and createFeature', () => {
  assert.strictEqual(prefix, '/reviews');
  assert.strictEqual(typeof createFeature, 'function');
});

test('POST /reviews rejects review without check-in (403)', () => {
  const feature = createFeature(makeContext([]));
  const res = feature.handle({
    method: 'POST',
    path: '/reviews',
    userId: 'demo-vu',
    body: { placeId: 'p001', rating: 5, comment: 'Great spot!' }
  });
  assert.strictEqual(res.status, 403);
});

test('POST /reviews succeeds after check-in and GET /reviews returns it', () => {
  const feature = createFeature(makeContext(['p001']));
  const created = feature.handle({
    method: 'POST',
    path: '/reviews',
    userId: 'demo-vu',
    body: { placeId: 'p001', rating: 4, comment: 'Nice coffee.' }
  });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.body.placeId, 'p001');
  assert.strictEqual(created.body.rating, 4);

  const list = feature.handle({ method: 'GET', path: '/reviews', query: { placeId: 'p001' }, userId: 'demo-vu' });
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.body.reviews.length, 1);
});
