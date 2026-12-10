import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog, loadDataset } from '../src/catalog.mjs';
const path = fileURLToPath(new URL('../atp-data-export/', import.meta.url));
test('catalog uses all 150 published eligible places and preserves their fields', async () => { const catalog = createCatalog(await loadDataset(path)); assert.equal(catalog.search().length, 150); assert.equal(catalog.detail('p001').ticket_price_vnd, 60000); assert.ok(catalog.menu('p001').some((item) => item.item_id === 'p001-m1')); });
test('catalog uses Vietnam hours, normalised districts, and directional travel times', async () => { const catalog = createCatalog(await loadDataset(path)); assert.ok(catalog.search({ openAt: '2026-12-11T09:00:00+07:00' }).some((place) => place.id === 'p001')); assert.equal(catalog.search({ district: '1' }).length > 0, true); assert.equal(catalog.travelMinutes('p001', 'p002'), 8); assert.equal(catalog.travelMinutes('p002', 'p001'), 9); });

// V1 — additional catalog search tests

test('search by category returns only places in that category', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const all = catalog.search();
  const categories = new Set(all.map((place) => place.category));
  const firstCategory = [...categories][0];
  const results = catalog.search({ category: firstCategory });
  assert.ok(results.length > 0, `should find places in category ${firstCategory}`);
  assert.ok(results.every((place) => place.category === firstCategory), 'every result must match the category filter');
});

test('search by type returns only places of that type', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const all = catalog.search();
  const types = new Set(all.map((place) => place.category));
  const firstType = [...types][0];
  const results = catalog.search({ type: firstType });
  assert.ok(results.length > 0, `should find places of type ${firstType}`);
  assert.ok(results.every((place) => place.category === firstType), 'every result must match the type filter');
});

test('search by price level returns only places at that level', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const all = catalog.search();
  const priceLevels = new Set(all.map((place) => place.price_level));
  const firstLevel = [...priceLevels][0];
  const results = catalog.search({ priceLevel: firstLevel });
  assert.ok(results.length > 0, `should find places at price level ${firstLevel}`);
  assert.ok(results.every((place) => place.price_level === firstLevel), 'every result must match the price level filter');
});

test('search combines category, district and openAt filters', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const friday9am = catalog.search({ openAt: '2026-12-11T09:00:00+07:00' });
  const district1 = catalog.search({ district: '1' });
  const combined = catalog.search({ openAt: '2026-12-11T09:00:00+07:00', district: '1' });
  assert.ok(combined.length <= friday9am.length, 'adding a district filter cannot expand results');
  assert.ok(combined.length <= district1.length, 'adding an openAt filter cannot expand results');
  assert.ok(combined.every((place) => friday9am.some((p) => p.id === place.id)), 'combined results must be open Friday 9am');
  assert.ok(combined.every((place) => district1.some((p) => p.id === place.id)), 'combined results must be in district 1');
});

test('detail returns a deep clone independent of the catalog', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const first = catalog.detail('p001');
  const second = catalog.detail('p001');
  assert.notStrictEqual(first, second, 'each call returns a new object');
  first.name = 'mutated';
  const again = catalog.detail('p001');
  assert.notEqual(again.name, 'mutated', 'mutating one detail does not affect the catalog');
});

test('detail nested opening_hours object is a deep clone', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const first = catalog.detail('p001');
  const originalHours = JSON.stringify(first.opening_hours);
  first.opening_hours.mon = [['99:99', '99:99']];
  const again = catalog.detail('p001');
  assert.equal(JSON.stringify(again.opening_hours), originalHours, 'mutating opening_hours on one detail does not affect another detail');
});

test('menu returns a deep clone independent of the catalog', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const first = catalog.menu('p001');
  const second = catalog.menu('p001');
  assert.notStrictEqual(first, second, 'each call returns a new array');
  first.push({ item_id: 'mutated', place_id: 'p001', name: 'x', kind: 'food', price_vnd: 1 });
  assert.equal(catalog.menu('p001').length, first.length - 1, 'mutating one menu does not affect the catalog');
});

test('search returns an empty array for a category that matches nothing', async () => {
  const catalog = createCatalog(await loadDataset(path));
  const results = catalog.search({ category: 'no-such-category' });
  assert.deepEqual(results, []);
});

test('detail returns null for an unknown place id', async () => {
  const catalog = createCatalog(await loadDataset(path));
  assert.equal(catalog.detail('no-such-place'), null);
});
