import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlaceData } from '../src/place-data.mjs';
import { INTERESTS, createProfileStore, loadProfiles } from '../src/profiles.mjs';

const published = await loadPlaceData(fileURLToPath(new URL('../atp-data-export/', import.meta.url)));
const profile = (userId, overrides = {}) => ({ userId, interests: ['history'], visitedPlaceIds: [], ...overrides });

test('the interests are the seventeen of the product owners README', () => {
  assert.deepEqual([...INTERESTS].sort(), ['architecture', 'art', 'cafe', 'culture', 'entertainment', 'family', 'food', 'history', 'local_life', 'music', 'nature', 'nightlife', 'photography', 'religion', 'shopping', 'street_food', 'view']);
});

test('the seed profiles load against the published places', async () => {
  const store = await loadProfiles(fileURLToPath(new URL('../data/profiles.json', import.meta.url)), { data: published });
  for (const userId of ['demo-member-1', 'demo-member-2', 'demo-member-3', 'demo-member-4']) {
    const { interests, visitedPlaceIds } = store.get(userId);
    assert.ok(interests.length > 0, userId);
    assert.ok(visitedPlaceIds.every((placeId) => published.place(placeId)), userId);
  }
});

test('a profile holds interests and visited places only, never a name or an email', () => {
  assert.throws(() => createProfileStore([profile('u1', { name: 'Linh' })]), TypeError);
  assert.throws(() => createProfileStore([profile('u1', { email: 'linh@example.com' })]), TypeError);
  assert.throws(() => createProfileStore([profile('u1', { interests: ['karaoke'] })]), TypeError);
  assert.throws(() => createProfileStore([profile('u1', { visitedPlaceIds: ['p999'] })], { data: published }), TypeError);
  assert.throws(() => createProfileStore([profile('u1'), profile('u1')]), TypeError);
});

test('an unknown user has an empty profile, and callers cannot change the store', () => {
  const store = createProfileStore([profile('u1', { visitedPlaceIds: ['p001'] })], { data: published });
  assert.deepEqual(store.get('nobody'), { interests: [], visitedPlaceIds: [] });
  const read = store.get('u1');
  read.interests.push('art');
  assert.deepEqual(store.get('u1').interests, ['history']);
});
