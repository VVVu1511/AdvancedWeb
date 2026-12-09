import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog, loadDataset } from '../src/catalog.mjs';
const path = fileURLToPath(new URL('../atp-data-export/', import.meta.url));
test('catalog uses all 150 published eligible places and preserves their fields', async () => { const catalog = createCatalog(await loadDataset(path)); assert.equal(catalog.search().length, 150); assert.equal(catalog.detail('p001').ticket_price_vnd, 60000); assert.ok(catalog.menu('p001').some((item) => item.item_id === 'p001-m1')); });
test('catalog uses Vietnam hours, normalised districts, and directional travel times', async () => { const catalog = createCatalog(await loadDataset(path)); assert.ok(catalog.search({ openAt: '2026-12-11T09:00:00+07:00' }).some((place) => place.id === 'p001')); assert.equal(catalog.search({ district: '1' }).length > 0, true); assert.equal(catalog.travelMinutes('p001', 'p002'), 8); assert.equal(catalog.travelMinutes('p002', 'p001'), 9); });
