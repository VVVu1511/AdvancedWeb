import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog, isEligiblePlace, isOpenAt, loadDataset } from '../src/catalog.mjs';

const datasetPath = fileURLToPath(new URL('../data/dataset.json', import.meta.url));

test('loads and exposes the dataset version without changing source data', async () => {
  const dataset = await loadDataset(datasetPath);
  assert.equal(dataset.version, 'team-fallback-2026-12-07');
  assert.equal(dataset.places.length, 4);
});

test('search filters checked, eligible places by type, district, price, and every opening period', async () => {
  const catalog = createCatalog(await loadDataset(datasetPath));
  assert.deepEqual(catalog.search({ type: 'cafe', district: '1', priceLevel: 1 }).map((place) => place.id), ['cafe-1']);
  assert.deepEqual(catalog.search({ openAt: '2026-12-07T12:30:00.000Z' }).map((place) => place.id), ['museum-1', 'park-1']);
  assert.deepEqual(catalog.search({ openAt: '2026-12-07T13:30:00.000Z' }).map((place) => place.id), ['museum-1', 'cafe-1', 'park-1']);
});

test('incomplete data is never an agent candidate but details and menus remain available for eligible places', async () => {
  const catalog = createCatalog(await loadDataset(datasetPath));
  assert.equal(isEligiblePlace(catalog.place('incomplete-1')), false);
  assert.equal(isOpenAt(catalog.place('cafe-1'), 'bad-time'), false);
  assert.equal(catalog.detail('incomplete-1'), null);
  assert.deepEqual(catalog.menu('cafe-1').map((item) => item.id), ['coffee', 'tea']);
  assert.equal(catalog.detail('museum-1').ticketPriceVnd, 30000);
});

test('a place with empty or malformed opening periods is ineligible', () => {
  const base = { id: 'invalid-hours', ticketPriceVnd: 0, menu: [{ id: 'entry', priceVnd: 0 }] };
  assert.equal(isEligiblePlace({ ...base, hours: {} }), false);
  assert.equal(isEligiblePlace({ ...base, hours: { 1: [] } }), false);
  assert.equal(isEligiblePlace({ ...base, hours: { 1: [null] } }), false);
  assert.equal(isEligiblePlace({ ...base, hours: { 1: [[900, 900]] } }), false);
  assert.equal(isEligiblePlace({ ...base, hours: { 1: [[480, 600]] } }), true);
});
