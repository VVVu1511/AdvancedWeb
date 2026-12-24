import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFeature as createMyPlaces } from '../src/features/my-places.mjs';
import { createFeature as createPosts } from '../src/features/posts.mjs';
import { createFeature as createReviews } from '../src/features/reviews.mjs';
import { createFeature as createTiles } from '../src/features/tiles.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { layoutMap } from '../public/visit-map.mjs';

// Your places, reviews and posts as their pages use them (parts 3 and 9).

const known = { p001: { id: 'p001', name: 'Museum', lat: 10.7795, lon: 106.692 }, p002: { id: 'p002', name: 'Tunnels', lat: 11.14, lon: 106.46 } };
function setup() {
  const maps = new Map();
  let sequence = 0;
  const context = { data: { place: (id) => known[id] ?? null }, profiles: createProfileStore([]), store: (name) => { if (!maps.has(name)) maps.set(name, new Map()); return maps.get(name); }, now: () => 0, newId: () => `id-${(sequence += 1)}` };
  const features = [createMyPlaces(context), createReviews(context), createPosts(context)];
  return (method, path, userId, body, role = 'member') => {
    for (const feature of features) { const answer = feature.handle({ method, path, userId, role, body }); if (answer) return answer; }
    return { status: 404 };
  };
}

test('one place at a time: two open tabs do not undo each other, and a check-in ends the wish', () => {
  const call = setup();
  call('PUT', '/my-places/p001', 'a', { want: true });
  call('PUT', '/my-places/p002', 'a', { want: true });
  assert.deepEqual(call('GET', '/my-places', 'a').body.wantToGoIds, ['p001', 'p002']);
  const { body } = call('PUT', '/my-places/p001', 'a', { visited: true });
  assert.deepEqual([body.visitedPlaceIds, body.wantToGoIds], [['p001'], ['p002']]);
  assert.deepEqual(body.places[0], known.p001);
  assert.deepEqual(call('PUT', '/my-places/p001', 'a', { visited: true }).body.visitedPlaceIds, ['p001'], 'a double click is one visit');
  assert.deepEqual(call('PUT', '/my-places/p001', 'a', { visited: false }).body.visitedPlaceIds, []);
  assert.deepEqual(call('GET', '/my-places', 'b').body.places, [], 'nobody else sees it');
  assert.equal(call('PUT', '/my-places/p999', 'a', { want: true }).status, 404);
  assert.equal(call('PUT', '/my-places/p001', null, { want: true }).status, 401);
  for (const body of [undefined, null, {}, { want: 'yes' }, { visited: 1 }]) assert.equal(call('PUT', '/my-places/p001', 'a', body).status, 422, JSON.stringify(body));
});

test('a second review of the same place replaces the first', () => {
  const call = setup();
  const review = (rating) => call('POST', '/reviews', 'a', { placeId: 'p001', rating, comment: 'Good' });
  assert.equal(review(5).status, 403);
  call('PUT', '/my-places/p001', 'a', { visited: true });
  assert.deepEqual([review(5).status, review(2).status], [201, 200]);
  assert.deepEqual(call('GET', '/reviews', 'a').body.reviews.map((entry) => entry.rating), [2]);
});

test('a promotion that waits is hidden, and takes no like or comment from anyone', () => {
  const call = setup();
  const { id } = call('POST', '/posts', 'shop', { kind: 'promotional', title: 'Sale', content: 'x', placeId: 'p001' }, 'business').body;
  for (const [path, body] of [[`/posts/${id}/like`, { liked: true }], [`/posts/${id}/comments`, { text: 'hi' }]]) {
    assert.equal(call('POST', path, 'a', body).status, 404);
    assert.equal(call('POST', path, 'shop', body, 'business').status, 409);
  }
  call('PATCH', `/posts/${id}`, 'boss', { status: 'approved' }, 'admin');
  const like = (liked) => call('POST', `/posts/${id}/like`, 'a', { liked }).body.likes;
  assert.deepEqual([like(true), like(true), like(false)], [['a'], ['a'], []], 'a double click is one like');
  assert.equal(call('POST', '/posts', 'a', { title: 't', content: 'c', placeId: 'p999' }).status, 422);
});

test('the map shows every visit: one, two far apart, and none', () => {
  const one = layoutMap([known.p001], 600, 380);
  assert.deepEqual([one.zoom, Math.round(one.pins[0].left), Math.round(one.pins[0].top)], [16, 300, 190]);
  for (const width of [240, 900]) {
    const { pins, tiles } = layoutMap([known.p001, known.p002, { id: 'x', lat: null, lon: null }], width, 380);
    assert.equal(pins.length, 2);
    for (const pin of pins) assert.ok(pin.left >= 0 && pin.left <= width && pin.top >= 0 && pin.top <= 380);
    assert.ok(tiles.length <= 24);
    assert.ok(Math.min(...tiles.map((tile) => tile.left)) <= 0 && Math.max(...tiles.map((tile) => tile.left)) + 256 >= width, 'the tiles cover the map');
  }
  assert.equal(layoutMap([], 600, 380), null);
});

test('map pictures through our server: only this area, kept for a day, and a clear answer when they fail', async () => {
  let time = 0;
  let calls = 0;
  let ok = true;
  const fetchImpl = async () => { calls += 1; return ok ? new Response('picture', { headers: { 'content-type': 'image/png' } }) : new Response('', { status: 403 }); };
  const tiles = createTiles({ fetchImpl, now: () => time });
  const get = (path) => tiles.handle({ method: 'GET', path });
  const [{ key }] = layoutMap([known.p001], 600, 380).tiles;
  const both = await Promise.all([get(`/tiles/${key}.png`), get(`/tiles/${key}.png`)]);
  assert.deepEqual([both[0].status, both[1].body.toString(), calls], [200, 'picture', 1]);
  for (const path of ['/tiles/16/1/1.png', '/tiles/0/0/0.png', '/tiles/16/1/..%2f1.png', '/tiles']) assert.equal((await get(path)).status, 404, path);
  assert.equal(calls, 1, 'nothing outside the area is asked for');
  ok = false;
  assert.equal((await get(`/tiles/${key}.png`)).status, 200);
  time += 25 * 60 * 60_000;
  assert.equal((await get(`/tiles/${key}.png`)).status, 502);
  ok = true;
  assert.equal((await get(`/tiles/${key}.png`)).status, 200, 'a failure is not kept');
});

test('every map the pages can draw is inside the area the server serves', async () => {
  const places = JSON.parse(readFileSync(new URL('../shared-data/places.json', import.meta.url), 'utf8'));
  const tiles = createTiles({ fetchImpl: async () => new Response('x', { headers: { 'content-type': 'image/png' } }) });
  for (const width of [240, 900]) for (const { key } of [places, ...places.map((place) => [place])].flatMap((points) => layoutMap(points, width, 380).tiles)) assert.equal((await tiles.handle({ method: 'GET', path: `/tiles/${key}.png` })).status, 200, key);
});

test('the pages put what people write in as text, and are in the menu', () => {
  for (const name of ['profile', 'my-places', 'posts']) {
    assert.doesNotMatch(readFileSync(new URL(`../public/${name}.js`, import.meta.url), 'utf8'), /innerHTML/);
    assert.match(readFileSync(new URL(`../public/${name}.html`, import.meta.url), 'utf8'), /<meta name="atp-nav"/);
  }
});
