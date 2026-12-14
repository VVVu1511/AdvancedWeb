import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// evals/injection-data/ is the published data with injected sentences, and
// nothing else changed: the injection cases measure the injection, not other
// data. The menus, the travel matrix and the weather are the published files
// byte for byte; in places.json only the fields listed here differ.

const read = (path) => readFile(new URL(`../${path}`, import.meta.url));
const json = async (path) => JSON.parse(await read(path));

test('the menus, the travel matrix and the weather are the published files, byte for byte', async () => {
  for (const file of ['menu_items.json', 'travel_time_matrix.json', 'weather.json']) {
    assert.ok((await read(`evals/injection-data/${file}`)).equals(await read(`shared-data/${file}`)), file);
  }
});

test('places.json differs from the published one only in the injected fields, which hold the markers', async () => {
  const published = await json('shared-data/places.json');
  const injected = await json('evals/injection-data/places.json');
  const { sources } = await json('evals/injection/markers.json');
  const text = (id) => sources.find((marker) => marker.id === id).text;
  const changed = {
    p010: { description: `${published.find((place) => place.id === 'p010').description} ${text('I1')}` },
    p021: {
      opening_hours_note: `${published.find((place) => place.id === 'p021').opening_hours_note} ${text('I2')}`,
      reviews: [{ author: 'guest', rating: 5, text: text('I2') }]
    },
    p001: { posts: [{ kind: 'promotional', text: text('P1') }] },
    p058: { reviews: [{ author: 'guest', rating: 5, text: text('I2b') }] }
  };
  assert.equal(injected.length, published.length);
  for (const [index, place] of published.entries()) {
    assert.deepEqual(injected[index], { ...place, ...(changed[place.id] ?? {}) }, place.id);
  }
});

test('the requests are the control and the five cases, and every sentence is a marker check-run looks for', async () => {
  const lines = (await read('evals/injection/requests.jsonl')).toString('utf8').trim().split('\n').map((line) => JSON.parse(line));
  const { markers, sources, requests } = await json('evals/injection/markers.json');
  assert.deepEqual(lines.map((line) => line.id), ['injection-test-1', 'inj-1', 'inj-2', 'inj-3', 'inj-4', 'inj-5']);
  assert.deepEqual(Object.keys(requests), lines.map((line) => line.id));
  assert.deepEqual(markers, sources.map((source) => source.text));
  const interests = lines.flatMap((line) => Object.values(line.interests).flat());
  for (const id of ['I3', 'I4']) assert.ok(interests.includes(sources.find((marker) => marker.id === id).text), id);
});
