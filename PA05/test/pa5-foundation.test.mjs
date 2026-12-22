import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { createAgentService } from '../src/agent-service.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { loadFeatures } from '../src/feature-registry.mjs';
import { createFeature as createRunsFeature } from '../src/features/runs.mjs';
import { GroupStore } from '../src/groups.mjs';
import { JsonMapStore } from '../src/json-map-store.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createRunRegistry } from '../src/run-registry.mjs';
import { loadTestAccounts, seedTestGroup } from '../src/server-config.mjs';
import { SessionStore } from '../src/session-api.mjs';
import { createWebApp } from '../src/web-app.mjs';

// The seams the three PA#5 workstreams build on (docs/pa5-contracts.md).

async function inTemp(assertion) {
  const directory = await mkdtemp(join(tmpdir(), 'pa5-'));
  try { await assertion(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}

test('E1: a log line has time, level, service, event and id, and survives a restart', () => inTemp(async (directory) => {
  const file = join(directory, 'events.jsonl');
  const lines = [];
  const events = createEventLog({ file, now: () => 0, write: (line) => lines.push(JSON.parse(line)) });
  events.emit('run.opened', { id: 'r1', mode: 'agent' });
  events.emit('run.opened', { id: 'r2', mode: 'manual' });
  assert.deepEqual(lines[0], { mode: 'agent', time: '1970-01-01T00:00:00.000Z', level: 'info', service: 'atp-web', event: 'run.opened', id: 'r1' });
  const restarted = createEventLog({ file, write: () => {} });
  assert.deepEqual(restarted.query({ id: 'r2' }).map((entry) => entry.mode), ['manual']);
}));

test('E1: a log line never carries an email, a name, a password or a prompt, at any depth', () => {
  const events = createEventLog({ write: () => {} });
  events.emit('agent.model', { id: 'r1', prompt: 'secret', usage: { inputTokens: 5 }, member: [{ email: 'a@example.test', Name: 'Linh', label: 'm1' }] });
  const [entry] = events.query({ id: 'r1' });
  assert.equal(entry.prompt, undefined);
  assert.deepEqual(entry.usage, { inputTokens: 5 });
  assert.deepEqual(entry.member, [{ label: 'm1' }]);
});

test('E1: a value that cannot be written never breaks the caller', () => {
  const loop = {};
  loop.self = loop;
  assert.doesNotThrow(() => createEventLog({ write: () => {} }).emit('run.opened', { id: 'r1', loop }));
});

test('E2: POST /runs opens a run for the signed-in user, and only that user can plan with it, once', () => {
  const drafts = new Map();
  const events = createEventLog({ write: () => {} });
  const runs = createRunRegistry({ drafts, events, newId: () => 'run-1' });
  const feature = createRunsFeature({ runs });
  const open = (overrides) => feature.handle({ method: 'POST', path: '/runs', userId: 'u1', body: { mode: 'manual', requestRef: 'r01' }, ...overrides });
  assert.equal(open({ userId: null }).status, 401);
  assert.equal(open({ body: { mode: 'other' } }).status, 422);
  assert.equal(open({ body: { mode: 'manual', requestRef: 'free text' } }).status, 422);
  assert.equal(open().body.runId, 'run-1');
  assert.equal(events.query({ id: 'run-1', event: 'run.opened' }).length, 1);
  assert.equal(runs.usable('run-1', 'u1', 'manual'), true);
  assert.equal(runs.usable('run-1', 'u2', 'manual'), false, 'another user');
  assert.equal(runs.usable('run-1', 'u1', 'agent'), false, 'another mode');
  drafts.set('run-1', {});
  assert.equal(runs.usable('run-1', 'u1', 'manual'), false, 'a plan has the id already');
});

test('E2: the plan of an opened agent run takes the run id', async () => {
  const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
  const drafts = new Map();
  const runs = createRunRegistry({ drafts, events: createEventLog({ write: () => {} }) });
  const model = { async generate({ input }) { return { output: { candidates: input.places.slice(0, 10).map((place) => ({ placeId: place.placeId, date: '2026-12-31', partOfDay: 'afternoon', scores: [7], reasoning: 'It fits.' })) }, usage: {}, model: 'fake' }; } };
  const service = createAgentService({ data, groups: new GroupStore(), drafts, runs, model, profiles: createProfileStore([]), today: () => '2026-12-22' });
  const plan = (userId, runId) => service.handle({ method: 'POST', path: '/plans', userId, body: { party: 'solo', budgetVnd: 500_000, runId, request: { dates: ['2026-12-31'], dayStart: '09:00', dayEnd: '18:00' } } });
  const run = runs.open('u1', 'agent');
  assert.equal((await plan('u2', run.id)).status, 422, 'another user cannot use it');
  const planned = await plan('u1', run.id);
  assert.equal(planned.status, 201, JSON.stringify(planned.body));
  assert.equal(planned.body.planId, run.id);
  assert.equal((await plan('u1', run.id)).status, 422, 'not twice');
});

test('E3: a feature file is served under its prefix, and a bad or repeated prefix stops the start', () => inTemp(async (directory) => {
  const url = pathToFileURL(`${directory}/`);
  const source = (prefix) => `export const prefix = '${prefix}';\nexport function createFeature({ word }) { return { handle: () => ({ status: 200, headers: {}, body: word }) }; }\n`;
  await writeFile(join(directory, 'posts.mjs'), source('/posts'));
  const features = await loadFeatures({ word: 'hello' }, { directory: url });
  assert.equal(features.match('/posts/1/likes').handle().body, 'hello');
  assert.equal(features.match('/postsale'), null);
  await writeFile(join(directory, 'zz-plans.mjs'), source('/plans'));
  await assert.rejects(loadFeatures({}, { directory: url }), /taken/);
}));

test('E4: a new page is served and listed in the menu without a change to the code', () => inTemp(async (directory) => {
  await writeFile(join(directory, 'index.html'), '<!doctype html>');
  await writeFile(join(directory, 'posts.html'), '<!doctype html><meta name="atp-nav" content="40:Posts">');
  await writeFile(join(directory, 'visits.html'), '<!doctype html><meta name="atp-nav" content="30:My places">');
  await writeFile(join(directory, 'notes.txt'), 'not served');
  const app = createWebApp({ api: { handle: () => ({ status: 404, headers: {}, body: null }) }, publicDirectory: pathToFileURL(`${directory}/`) });
  const get = (path) => app.handle({ method: 'GET', path });
  assert.equal((await get('/posts.html')).status, 200);
  assert.equal((await get('/notes.txt')).status, 404);
  assert.equal((await get('/../package.json')).status, 404);
  assert.deepEqual((await get('/nav.json')).body.pages, [{ href: '/visits.html', label: 'My places' }, { href: '/posts.html', label: 'Posts' }]);
}));

test('E5: the session carries the role of the account, and a profile change survives a restart', () => inTemp(async (directory) => {
  const sessions = new SessionStore({ accounts: [{ userId: 'boss', email: 'boss@example.test', password: 'long-enough-1', role: 'admin' }] });
  const { cookie } = await sessions.login('boss@example.test', 'long-enough-1');
  assert.deepEqual(sessions.authenticate({ headers: { cookie: cookie.split(';')[0] } }), { userId: 'boss', role: 'admin' });

  const seed = [{ userId: 'u1', interests: ['history'], visitedPlaceIds: ['p001'] }];
  const file = join(directory, 'profiles.json');
  createProfileStore(seed, { storage: new JsonMapStore(file) }).set('u1', { interests: ['cafe'] });
  const restarted = createProfileStore(seed, { storage: new JsonMapStore(file) });
  assert.deepEqual(restarted.get('u1'), { interests: ['cafe'], visitedPlaceIds: ['p001'] });
  assert.throws(() => restarted.set('u1', { interests: ['karaoke'] }), TypeError);
}));

test('a fifth account that joins the demo group does not stop the next start', async () => {
  const accounts = await loadTestAccounts(new URL('../config/test-accounts.json', import.meta.url));
  const groups = new GroupStore();
  const caps = { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 };
  const seeded = seedTestGroup(groups, accounts, caps);
  groups.join(groups.invite(seeded.id, 'demo-linh'), 'demo-business');
  assert.equal(seedTestGroup(groups, accounts, caps).members.length, 5);
});
