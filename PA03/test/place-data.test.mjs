import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPlaceData, loadPlaceData, PlaceDataError } from '../src/place-data.mjs';

const fixtureDirectory = fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url));
const publishedDirectory = fileURLToPath(new URL('../atp-data-export/', import.meta.url));

async function fixtureFiles() {
  const read = async (file) => JSON.parse(await readFile(new URL(`./fixtures/atp-mini/${file}`, import.meta.url), 'utf8'));
  return { places: await read('places.json'), menuItems: await read('menu_items.json'), travelMatrix: await read('travel_time_matrix.json') };
}

test('loads the product owners format and keeps the published field names', async () => {
  const data = await loadPlaceData(fixtureDirectory);
  assert.equal(data.places.length, 6);
  const museum = data.place('f01');
  assert.equal(museum.ticket_price_vnd, 60000);
  assert.equal(museum.indoor_outdoor, 'indoor');
  assert.deepEqual(museum.opening_hours.tue, [['07:30', '17:30']]);
  assert.equal(data.place('unknown'), null);
});

test('menus are joined by place_id and items are found by item_id', async () => {
  const data = await loadPlaceData(fixtureDirectory);
  assert.deepEqual(data.menuOf('f02').map((item) => item.item_id), ['f02-m1', 'f02-m2', 'f02-m3']);
  assert.deepEqual(data.menuOf('f06'), []);
  assert.deepEqual(data.menuOf('unknown'), []);
  assert.equal(data.item('f02-m2').price_vnd, 45000);
  assert.equal(data.item('f02-m2').place_id, 'f02');
  assert.equal(data.item('invented-item'), null);
});

test('a place without valid hours, ticket price, or menu is never eligible as a candidate', async () => {
  const data = await loadPlaceData(fixtureDirectory);
  assert.equal(data.isEligible('f01'), true);
  assert.equal(data.isEligible('f04'), true, 'a period past midnight is valid opening time');
  assert.equal(data.isEligible('f06'), false, 'no menu item');
  assert.equal(data.isEligible('unknown'), false);
  assert.deepEqual(data.eligiblePlaces().map((place) => place.id), ['f01', 'f02', 'f03', 'f04', 'f05']);

  const files = await fixtureFiles();
  const withoutTicket = files.places.map((place) => place.id === 'f01' ? { ...place, ticket_price_vnd: null } : place);
  assert.equal(createPlaceData({ ...files, places: withoutTicket }).isEligible('f01'), false);
  const withoutHours = files.places.map((place) => place.id === 'f02' ? { ...place, opening_hours: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } } : place);
  assert.equal(createPlaceData({ ...files, places: withoutHours }).isEligible('f02'), false);
});

test('travel time is looked up in the exact direction through place_ids, not places.json order', async () => {
  const data = await loadPlaceData(fixtureDirectory);
  assert.equal(data.travelMinutes('f01', 'f02'), 9);
  assert.equal(data.travelMinutes('f02', 'f01'), 11, 'the two directions differ');
  assert.equal(data.travelMinutes('f03', 'f01'), 15);
  assert.equal(data.travelMinutes('f01', 'f01'), 0);
  assert.equal(data.travelMinutes('f01', 'unknown'), null);
});

test('loaded data cannot be modified by callers', async () => {
  const data = await loadPlaceData(fixtureDirectory);
  assert.throws(() => { data.place('f01').ticket_price_vnd = 1; }, TypeError);
  assert.throws(() => { data.item('f01-m1').price_vnd = 1; }, TypeError);
  assert.throws(() => { data.places.push({}); }, TypeError);
});

test('inconsistent data is rejected when it is loaded', async () => {
  const files = await fixtureFiles();
  assert.throws(() => createPlaceData({ ...files, places: [...files.places, files.places[0]] }), PlaceDataError, 'duplicate place id');
  assert.throws(() => createPlaceData({ ...files, menuItems: [...files.menuItems, { item_id: 'x-m1', place_id: 'x', name: 'x', kind: 'food', price_vnd: 1 }] }), PlaceDataError, 'menu item for an unknown place');
  assert.throws(() => createPlaceData({ ...files, menuItems: [...files.menuItems, { ...files.menuItems[0] }] }), PlaceDataError, 'duplicate item id');
  assert.throws(() => createPlaceData({ ...files, menuItems: files.menuItems.map((item, index) => index === 0 ? { ...item, price_vnd: 1.5 } : item) }), PlaceDataError, 'non-integer price');
  assert.throws(() => createPlaceData({ ...files, travelMatrix: { ...files.travelMatrix, place_ids: files.travelMatrix.place_ids.slice(1) } }), PlaceDataError, 'matrix does not cover every place');
  assert.throws(() => createPlaceData({ ...files, travelMatrix: { ...files.travelMatrix, minutes: files.travelMatrix.minutes.slice(1) } }), PlaceDataError, 'matrix is not square');
  await assert.rejects(loadPlaceData(fileURLToPath(new URL('./fixtures/missing/', import.meta.url))), PlaceDataError);
});

test('the published product owners data loads, and every place is eligible', async () => {
  const data = await loadPlaceData(publishedDirectory);
  assert.equal(data.places.length, 150);
  assert.equal(data.eligiblePlaces().length, 150);
  assert.equal(data.menuOf('p001').length, 3);
  assert.equal(data.item('p001-m1').price_vnd, data.place('p001').ticket_price_vnd, 'the ticket is a menu item');
  assert.equal(data.travelMinutes('p001', 'p002'), 8);
  assert.equal(data.travelMinutes('p002', 'p001'), 9);
});
