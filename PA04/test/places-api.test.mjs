import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPa3Application } from '../src/application.mjs';
import { createCatalog } from '../src/catalog.mjs';
import { createHttpServer } from '../src/http.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createPlacesApi, PLACE_TYPES } from '../src/places-api.mjs';

// Search and place detail (rubric criterion 1): by type, district, open at a
// weekday and time with every opening period, and price level; a detail page
// with the menu. Read-only and public: the place data holds nothing personal.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const api = createPlacesApi({ catalog: createCatalog(data) });
const search = (query) => api.handle({ method: 'GET', path: '/places', query });
const ids = (response) => response.body.places.map((place) => place.id);

test('with no filter, search lists every place the agent may use, each with what the list shows', () => {
  const response = search({});
  assert.equal(response.status, 200);
  assert.equal(response.body.count, 150);
  assert.equal(response.body.places.length, 150);
  assert.equal(response.body.options.types.length, 12, 'the filter choices come with every answer');
  assert.ok(response.body.options.districts.includes('Quận 1') && response.body.options.districts.includes('Thủ Đức (Quận 2)'));
  assert.deepEqual(response.body.places.find((place) => place.id === 'p001'), {
    id: 'p001',
    name: 'Bảo tàng Chứng tích Chiến tranh',
    nameEn: 'War Remnants Museum',
    type: 'museum',
    district: 'Quận 3',
    priceLevel: 2,
    ticketPriceVnd: 60_000,
    setting: 'indoor',
    typicalDurationMin: 120,
    interests: ['history', 'culture']
  });
});

test('search by type, district and price level', () => {
  assert.equal(PLACE_TYPES.length, 12);
  const museums = search({ type: 'museum' });
  assert.equal(museums.body.count, 12);
  assert.ok(museums.body.places.every((place) => place.type === 'museum'));

  const district1 = search({ district: 'quan 1' });
  assert.ok(district1.body.count > 0);
  assert.ok(district1.body.places.every((place) => place.district === 'Quận 1'), 'Quận 1 only, not Quận 10 or 11');

  const cheap = search({ priceLevel: '1' });
  assert.ok(cheap.body.count > 0 && cheap.body.places.every((place) => place.priceLevel === 1));

  const combined = search({ type: 'cafe', district: 'Quận 1', priceLevel: '2' });
  assert.ok(combined.body.places.every((place) => place.type === 'cafe' && place.district === 'Quận 1' && place.priceLevel === 2));
});

test('open at a weekday and time counts every opening period: a midday break, a closed day, past midnight', () => {
  // p005 opens Monday 07:30-11:30 and 13:30-17:00.
  assert.ok(!ids(search({ day: 'mon', time: '12:00' })).includes('p005'), 'closed over the midday break');
  assert.ok(ids(search({ day: 'mon', time: '14:00' })).includes('p005'), 'open again in the second period');
  // p002 is closed on Mondays.
  assert.ok(!ids(search({ day: 'mon', time: '10:00' })).includes('p002'));
  // p098 opens Monday 14:00-26:00, so it is still open at 01:00 on Tuesday.
  assert.ok(ids(search({ day: 'tue', time: '01:00' })).includes('p098'));
  assert.ok(!ids(search({ day: 'mon', time: '13:00' })).includes('p098'));

  const open = search({ day: 'mon', time: '12:00' });
  assert.ok(open.body.places.every((place) => Array.isArray(place.hoursOnDay)), 'each result shows its periods that day');
  assert.deepEqual(search({ day: 'mon', time: '14:00' }).body.places.find((place) => place.id === 'p005').hoursOnDay, [['07:30', '11:30'], ['13:30', '17:00']]);
});

test('search by name, in Vietnamese or English, with or without accents', () => {
  assert.deepEqual(ids(search({ q: 'war remnants' })), ['p001']);
  assert.deepEqual(ids(search({ q: 'chung tich' })), ['p001']);
});

test('invalid filters are refused with 422 and the field named', () => {
  for (const [query, field] of [
    [{ type: 'zoo' }, 'type'],
    [{ priceLevel: '5' }, 'priceLevel'],
    [{ priceLevel: 'cheap' }, 'priceLevel'],
    [{ day: 'monday', time: '10:00' }, 'day'],
    [{ day: 'mon', time: '25:00' }, 'time'],
    [{ day: 'mon' }, 'time'],
    [{ time: '10:00' }, 'day'],
    [{ q: 'x'.repeat(81) }, 'q'],
    [{ ownerId: 'u1' }, 'ownerId']
  ]) {
    const response = search(query);
    assert.equal(response.status, 422, JSON.stringify(query));
    assert.equal(response.headers['content-type'], 'application/problem+json');
    assert.equal(response.body.field, field, JSON.stringify(query));
  }
});

test('a place detail has its menu, every opening period, the photo credits and no internal fields', () => {
  const response = api.handle({ method: 'GET', path: '/places/p005' });
  assert.equal(response.status, 200);
  const place = response.body;
  assert.equal(place.id, 'p005');
  assert.deepEqual(place.openingHours.mon, [['07:30', '11:30'], ['13:30', '17:00']]);
  assert.ok(place.menu.length > 0);
  for (const item of place.menu) {
    assert.deepEqual(Object.keys(item).sort(), ['id', 'kind', 'name', 'priceVnd']);
    assert.ok(Number.isInteger(item.priceVnd));
  }
  assert.ok(Array.isArray(place.photos));
  for (const photo of place.photos) assert.ok(photo.author && photo.license && photo.page.startsWith('https://commons.wikimedia.org/'));
  for (const field of ['address', 'description', 'setting', 'ticketPriceVnd', 'priceLevel', 'typicalDurationMin', 'type', 'district']) assert.ok(field in place, field);
  for (const field of ['verification', 'notes', 'sources', 'checked_at', 'images']) assert.ok(!(field in place), field);
});

test('an unknown place is 404, and other methods are not served', () => {
  assert.equal(api.handle({ method: 'GET', path: '/places/p999' }).status, 404);
  assert.equal(api.handle({ method: 'GET', path: '/places/p001/extra' }).status, 404);
  assert.equal(api.handle({ method: 'POST', path: '/places' }).status, 405);
});

test('the composed app serves search to anyone, with the query string read from the URL', async () => {
  const application = createPa3Application({ accounts: [{ userId: 'reader', email: 'reader@example.test', password: 'PA3-reader-2026!' }], data, buildSchedule: () => { throw new Error('not used'); }, secureCookies: false });
  const server = createHttpServer(application.app, { authenticate: application.authenticate });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${url}/places?type=museum&day=mon&time=09%3A00`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.count > 0 && body.places.every((place) => place.type === 'museum'));
    assert.equal((await fetch(`${url}/places/p001`)).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the list is in Vietnamese alphabetical order by name, so a reader can scan it', () => {
  const names = search({}).body.places.map((place) => place.name);
  assert.deepEqual(names, [...names].sort((first, second) => first.localeCompare(second, 'vi')));
});

test('with a day and time, each place says which opening period covers it, even one from the day before', () => {
  const late = search({ day: 'tue', time: '01:00' }).body.places.find((place) => place.id === 'p098');
  assert.deepEqual(late.openPeriod, { day: 'mon', opens: '14:00', closes: '26:00' }, 'open since Monday afternoon, not Tuesday');
  const afternoon = search({ day: 'mon', time: '14:00' }).body.places.find((place) => place.id === 'p005');
  assert.deepEqual(afternoon.openPeriod, { day: 'mon', opens: '13:30', closes: '17:00' });
  for (const [day, time] of [['mon', '00:30'], ['wed', '12:00'], ['sat', '23:59'], ['sun', '06:00']]) {
    for (const place of search({ day, time }).body.places) assert.ok(place.openPeriod, `${place.id} at ${day} ${time}`);
  }
  assert.ok(!('openPeriod' in search({}).body.places[0]), 'no period without a day and time');
});

test('a malformed place id is 404, not a server error', () => {
  assert.equal(api.handle({ method: 'GET', path: '/places/%E0%A4%A' }).status, 404);
});

test('search and detail answers may be cached for five minutes: the data does not change while the server runs', () => {
  assert.equal(search({}).headers['cache-control'], 'public, max-age=300');
  assert.equal(api.handle({ method: 'GET', path: '/places/p001' }).headers['cache-control'], 'public, max-age=300');
  assert.equal(search({ type: 'zoo' }).headers['cache-control'], undefined, 'an error is not cached');
});
