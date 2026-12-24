import assert from 'node:assert/strict';
import test from 'node:test';
import { codeMatch, matchPeople } from '../src/companion-match.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { createFeature } from '../src/features/companions.mjs';
import { computeMetrics } from '../src/ops-metrics.mjs';
import { createProfileStore } from '../src/profiles.mjs';

// Travel companions (scope 10): opt in, AI match score, block, report.

const interests = { 'demo-a': ['history', 'food'], 'demo-b': ['architecture'], 'demo-c': ['nightlife'] };
function setup({ generate, now } = {}) {
  const maps = new Map();
  const store = (name) => { if (!maps.has(name)) maps.set(name, new Map()); return maps.get(name); };
  const prompts = [];
  const model = { name: 'fake', async generate(call) { prompts.push(`${call.system}\n${call.prompt}`); return generate ? generate(call) : { output: { matches: call.input.people.map(({ person }) => ({ person, score: 81, reason: 'History goes well with architecture.' })) }, usage: { inputTokens: 200, outputTokens: 40 }, model: 'gemini-3.5-flash-lite' }; } };
  const events = createEventLog({ write: () => {} });
  let sequence = 0;
  const feature = createFeature({ store, events, model, profiles: createProfileStore(Object.entries(interests).map(([userId, list]) => ({ userId, interests: list, visitedPlaceIds: [] }))), newId: () => `id-${(sequence += 1)}`, now });
  const call = (method, path, userId, body, role = 'member') => feature.handle({ method, path, userId, role, body });
  const join = (userId, alias, dates = {}) => call('PUT', '/companions/me', userId, { alias, ...dates });
  return { call, join, prompts, events };
}
const seen = async (site, userId) => (await site.call('GET', '/companions', userId)).body.companions.map((person) => person.alias);

test('only people who opted in are seen, and only by people who opted in', async () => {
  const site = setup();
  await site.join('demo-a', 'An');
  assert.deepEqual(await seen(site, 'demo-b'), [], 'looking needs an opt-in');
  assert.equal((await site.call('POST', '/companions/matches', 'demo-b')).status, 403);
  await site.join('demo-b', 'Binh');
  assert.deepEqual(await seen(site, 'demo-b'), ['An']);
  await site.call('DELETE', '/companions/me', 'demo-a');
  assert.deepEqual(await seen(site, 'demo-b'), []);
  assert.equal((await site.call('GET', '/companions', null)).status, 401);
});

test('the score comes from the AI model, which reads interests and nothing about who they are', async () => {
  const site = setup({ now: () => Date.parse('2026-12-24T09:00:00+07:00') }); // the dates below are never over
  await site.join('demo-a', 'An Nguyen', { from: '2026-12-28', to: '2026-12-31' });
  await site.join('demo-b', 'Binh Tran', { from: '2026-12-30', to: '2027-01-02' });
  const { body } = await site.call('POST', '/companions/matches', 'demo-a');
  assert.deepEqual(body.companions[0].match, { score: 81, reason: 'History goes well with architecture.', scoredBy: 'model' });
  assert.deepEqual(body.companions[0].sharedDates, { from: '2026-12-30', to: '2026-12-31' });
  assert.doesNotMatch(site.prompts.join(), /demo-|Nguyen|Tran|Binh|2026|id-/);
  assert.doesNotMatch(JSON.stringify(body), /demo-/, 'no account id reaches another person');
  await site.call('POST', '/companions/matches', 'demo-a');
  assert.equal(site.prompts.length, 1, 'the same interests are not scored twice');
  assert.equal(computeMetrics(site.events.query()).spend.window.usd, 0.00016, 'the call counts in the model spend');
});

test('when the model fails or answers badly, code gives a score that says so, and the model is tried again', async () => {
  for (const generate of [async () => { throw new Error('503'); }, async () => ({ output: { matches: [{ person: 'c1', score: 900, reason: 'x' }] } }), async () => ({ output: { matches: [] } })]) {
    const site = setup({ generate });
    await site.join('demo-a', 'An');
    await site.join('demo-b', 'Binh');
    const { body } = await site.call('POST', '/companions/matches', 'demo-a');
    assert.equal(body.companions[0].match.scoredBy, 'code');
    await site.call('POST', '/companions/matches', 'demo-a');
    assert.equal(site.prompts.length, 2);
    assert.equal(site.events.query({ event: 'companion.model' })[0].level, 'error');
  }
  const [late] = await matchPeople({ model: { generate: () => new Promise(() => {}) }, mine: ['food'], people: [{ interests: ['food'] }], timeoutMs: 20 });
  assert.equal(late.scoredBy, 'code');
  assert.equal(codeMatch(['food', 'art'], ['food']).score, 50);
  assert.equal(codeMatch([], []).score, 0);
});

test('a block hides both from each other, and only the one who blocked can undo it', async () => {
  const site = setup();
  await site.join('demo-a', 'An');
  await site.join('demo-b', 'Binh');
  const [b] = (await site.call('GET', '/companions', 'demo-a')).body.companions;
  const [a] = (await site.call('GET', '/companions', 'demo-b')).body.companions;
  const blocked = await site.call('POST', `/companions/${b.id}/block`, 'demo-a');
  assert.deepEqual(blocked.body.blocked.map((person) => person.alias), ['Binh']);
  assert.deepEqual([await seen(site, 'demo-a'), await seen(site, 'demo-b')], [[], []]);
  assert.equal((await site.call('DELETE', `/companions/${a.id}/block`, 'demo-b')).status, 404, 'the answer does not tell about the block');
  assert.deepEqual((await site.call('GET', '/companions', 'demo-b')).body.blocked, []);
  await site.call('DELETE', `/companions/${b.id}/block`, 'demo-a');
  assert.deepEqual(await seen(site, 'demo-b'), ['An']);
});

test('a report also blocks, and an admin can remove the person', async () => {
  const site = setup();
  await site.join('demo-a', 'An');
  await site.join('demo-b', 'Binh');
  await site.join('demo-c', 'Chi');
  const b = (await site.call('GET', '/companions', 'demo-a')).body.companions.find((person) => person.alias === 'Binh');
  assert.equal((await site.call('POST', `/companions/${b.id}/report`, 'demo-a', { reason: 'nonsense' })).status, 422);
  assert.equal((await site.call('POST', `/companions/${b.id}/report`, 'demo-a', { reason: 'unsafe' })).status, 201);
  assert.deepEqual(await seen(site, 'demo-a'), ['Chi']);
  assert.equal((await site.call('GET', '/companions/reports', 'demo-a')).status, 403);
  const [report] = (await site.call('GET', '/companions/reports', 'boss', undefined, 'admin')).body.reports;
  assert.deepEqual([report.alias, report.reason, report.status], ['Binh', 'unsafe', 'open']);
  await site.call('PATCH', `/companions/reports/${report.id}`, 'boss', { action: 'suspend' }, 'admin');
  assert.deepEqual(await seen(site, 'demo-c'), ['An']);
  assert.equal((await site.join('demo-b', 'Binh again')).status, 403);
});

test('an alias cannot carry an email or a phone number, and dates must make sense', async () => {
  const site = setup();
  for (const alias of ['a@b.vn', '0901 234 567', 'x', '<b>An</b>', undefined]) assert.equal((await site.join('demo-a', alias)).status, 422, String(alias));
  assert.equal((await site.join('demo-a', 'An', { from: '2026-12-31', to: '2026-12-30' })).status, 422);
  assert.equal((await site.join('demo-a', 'An', { from: '2026-12-31' })).status, 422);
  assert.equal((await site.join('demo-a', 'Phạm Thái 2')).status, 200);
});

test('the same person is not reported twice while the first report is open', async () => {
  const site = setup();
  await site.join('demo-a', 'An');
  await site.join('demo-b', 'Binh');
  const [b] = (await site.call('GET', '/companions', 'demo-a')).body.companions;
  assert.equal((await site.call('POST', `/companions/${b.id}/report`, 'demo-a', { reason: 'unsafe' })).status, 201);
  assert.equal((await site.call('POST', `/companions/${b.id}/report`, 'demo-a', { reason: 'other' })).status, 409);
  assert.equal((await site.call('GET', '/companions/reports', 'boss', undefined, 'admin')).body.reports.length, 1);
});
