import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeature, prefix } from '../src/features/posts.mjs';

function makeContext() {
  const stores = new Map();
  let n = 0;
  return {
    store: (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return stores.get(name);
    },
    newId: () => `post-${++n}`,
    now: () => Date.UTC(2026, 11, 22, 12, 0, n)
  };
}

test('posts feature exports prefix and createFeature', () => {
  assert.strictEqual(prefix, '/posts');
  assert.strictEqual(typeof createFeature, 'function');
});

test('moment post is approved immediately; promotional post requires business role and admin approval', () => {
  const feature = createFeature(makeContext());

  const moment = feature.handle({
    method: 'POST',
    path: '/posts',
    userId: 'm1',
    role: 'member',
    body: { title: 'Morning coffee', content: 'Quiet garden seating.' }
  });
  assert.strictEqual(moment.status, 201);
  assert.strictEqual(moment.body.status, 'approved');

  const memberPromo = feature.handle({
    method: 'POST',
    path: '/posts',
    userId: 'm1',
    role: 'member',
    body: { title: 'Promo', content: '50% off', kind: 'promotional' }
  });
  assert.strictEqual(memberPromo.status, 403);

  const bizPromo = feature.handle({
    method: 'POST',
    path: '/posts',
    userId: 'biz1',
    role: 'business',
    body: { title: 'Promo', content: '50% off', kind: 'promotional' }
  });
  assert.strictEqual(bizPromo.status, 201);
  assert.strictEqual(bizPromo.body.status, 'pending');

  const memberApprove = feature.handle({
    method: 'PATCH',
    path: `/posts/${bizPromo.body.id}`,
    userId: 'm1',
    role: 'member',
    body: { status: 'approved' }
  });
  assert.strictEqual(memberApprove.status, 403);

  const adminApprove = feature.handle({
    method: 'PATCH',
    path: `/posts/${bizPromo.body.id}`,
    userId: 'admin1',
    role: 'admin',
    body: { status: 'approved' }
  });
  assert.strictEqual(adminApprove.status, 200);
  assert.strictEqual(adminApprove.body.status, 'approved');
});

test('posts support likes and comments', () => {
  const feature = createFeature(makeContext());
  const created = feature.handle({
    method: 'POST',
    path: '/posts',
    userId: 'm1',
    role: 'member',
    body: { title: 'Trip', content: 'Great day!' }
  });

  const liked = feature.handle({ method: 'POST', path: `/posts/${created.body.id}/like`, userId: 'm2', role: 'member' });
  assert.strictEqual(liked.status, 200);
  assert.deepStrictEqual(liked.body.likes, ['m2']);

  const commented = feature.handle({
    method: 'POST',
    path: `/posts/${created.body.id}/comments`,
    userId: 'm2',
    role: 'member',
    body: { text: 'Looks fun!' }
  });
  assert.strictEqual(commented.status, 201);
  assert.strictEqual(commented.body.comments.length, 1);
});
