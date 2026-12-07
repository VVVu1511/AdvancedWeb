import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog, loadDataset } from '../src/catalog.mjs';
import { createFinalSaveApi } from '../src/final-save-api.mjs';
import { GroupStore } from '../src/groups.mjs';
import { createHttpServer } from '../src/http.mjs';

const datasetPath = fileURLToPath(new URL('../data/dataset.json', import.meta.url));

async function fixture({ thaiCap = 200000, totalCap = 500000, rainy = false } = {}) {
  const dataset = await loadDataset(datasetPath);
  if (rainy) dataset.weather = [{ at: '2026-12-07T09:00:00.000Z', rainProbability: 0.61 }];
  const groups = new GroupStore();
  const created = groups.create({ ownerId: 'vu', totalCapVnd: totalCap, inviteToken: 'team' });
  groups.join('team', 'thai');
  groups.setPersonalCap(created.id, 'thai', 'thai', thaiCap);
  const app = createFinalSaveApi({ catalog: createCatalog(dataset), groups, drafts: new Map([['draft-1', { id: 'draft-1', ownerId: 'vu', groupId: created.id }]]) });
  const server = createHttpServer(app, {
    authenticate: (request) => request.headers.authorization === 'Bearer test-vu' ? 'vu' : null
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/plans/draft-1/save` };
}

async function save(options, plan) {
  const reply = await fetch(options.url, { method: 'POST', headers: { authorization: 'Bearer test-vu', 'content-type': 'application/json' }, body: JSON.stringify(plan) });
  return { status: reply.status, body: await reply.json() };
}

async function withFixture(config, assertion) {
  const options = await fixture(config);
  try { await assertion(options); } finally { await new Promise((resolve, reject) => options.server.close((error) => error ? reject(error) : resolve())); }
}

const museum = { placeId: 'museum-1', itemId: 'entry', startAt: '2026-12-07T09:00:00.000Z', endAt: '2026-12-07T10:00:00.000Z' };

test('direct Save request rejects a closed place and names the opening-hours rule', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ placeId: 'cafe-1', itemId: 'coffee', startAt: '2026-12-07T12:30:00.000Z', endAt: '2026-12-07T13:00:00.000Z' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'opening-hours');
}));

test('direct Save request accepts a valid plan within personal and group caps', async () => withFixture({ thaiCap: 100000, totalCap: 200000 }, async (options) => {
  const result = await save(options, { stops: [museum] });
  assert.equal(result.status, 200);
  assert.equal(result.body.validation, 'passed');
}));

test('direct Save request rejects spending over the lowest group cap', async () => withFixture({ thaiCap: 20000 }, async (options) => {
  const result = await save(options, { stops: [museum] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'spending');
}));

test('direct Save request compares personal caps to the full per-attendee cost', async () => withFixture({ thaiCap: 40000 }, async (options) => {
  const result = await save(options, { stops: [museum] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'spending');
}));

test('direct Save request multiplies per-attendee cost by group size for the group cap', async () => withFixture({ totalCap: 100000 }, async (options) => {
  const result = await save(options, { stops: [museum] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'spending');
}));

test('direct Save request rejects a visit that continues through a closed period', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ placeId: 'cafe-1', itemId: 'coffee', startAt: '2026-12-07T11:30:00.000Z', endAt: '2026-12-07T13:30:00.000Z' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'opening-hours');
}));

test('direct Save request rejects multi-day intervals that do not fit in one opening period', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ placeId: 'park-1', itemId: 'entry', startAt: '2026-12-07T08:00:00.000Z', endAt: '2026-12-08T09:00:00.000Z' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'opening-hours');
}));

test('direct Save request rejects unsupported timestamp values', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ ...museum, startAt: 'tomorrow at nine' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'schema');
}));

test('direct Save request rejects invalid calendar dates even when the timestamp shape is ISO', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ ...museum, startAt: '2026-02-30T09:00:00.000Z' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'schema');
}));

test('direct Save request rejects a gap shorter than motorbike travel time', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [museum, { placeId: 'cafe-1', itemId: 'coffee', startAt: '2026-12-07T10:05:00.000Z', endAt: '2026-12-07T11:00:00.000Z' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'travel-gap');
}));

test('direct Save request rejects an invented place', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ ...museum, placeId: 'invented-place' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'place-or-item-exists');
}));

test('direct Save request rejects an invented menu item', async () => withFixture({}, async (options) => {
  const result = await save(options, { stops: [{ ...museum, itemId: 'invented-item' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'place-or-item-exists');
}));

test('direct Save request rejects an outdoor stop above the 60 percent rain threshold', async () => withFixture({ rainy: true }, async (options) => {
  const result = await save(options, { stops: [{ placeId: 'park-1', itemId: 'entry', startAt: '2026-12-07T04:00:00-05:00', endAt: '2026-12-07T05:00:00-05:00' }] });
  assert.equal(result.status, 422);
  assert.equal(result.body.rule, 'rain');
}));
