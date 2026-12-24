import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog } from '../src/catalog.mjs';
import { createPlacesApi } from '../src/places-api.mjs';
import { loadPlaceData } from '../src/place-data.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const api = createPlacesApi({ catalog: createCatalog(data) });
const rawPlaces = JSON.parse(readFileSync(new URL('../shared-data/places.json', import.meta.url), 'utf8'));

test('places-api excludes unclear licenses and provides src and category placeholder', () => {
  for (const raw of rawPlaces) {
    const res = api.handle({ method: 'GET', path: `/places/${raw.id}`, query: {} });
    assert.strictEqual(res.status, 200);
    const body = res.body;
    assert.ok(body.placeholder && body.placeholder.startsWith('/images/placeholder-'), `${raw.id} missing placeholder`);
    assert.ok(existsSync(new URL(`../public${body.placeholder}`, import.meta.url)), `missing asset ${body.placeholder}`);
    for (const photo of body.photos) {
      assert.ok(!/chưa rõ|unknown/i.test(photo.license), `${raw.id} leaked unclear license: ${photo.license}`);
      assert.ok(photo.src && photo.src.startsWith('/images/'), `${raw.id} photo missing src`);
      assert.ok(existsSync(new URL(`../public${photo.src}`, import.meta.url)), `missing photo asset ${photo.src}`);
    }
  }
});

test('place.html and place.js render place images and OpenStreetMap tile map with pin', () => {
  const html = readFileSync(new URL('../public/place.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/place.js', import.meta.url), 'utf8');
  assert.match(html, /id="place-gallery"/);
  assert.match(html, /id="place-map-view"/);
  assert.match(js, /tile\.openstreetmap\.org/);
  assert.match(js, /place-map-pin/);
});
