import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runAttacks } from '../scripts/attack-deployment.mjs';
import { createAgentService } from '../src/agent-service.mjs';
import { createPa3Application } from '../src/application.mjs';
import { GroupStore } from '../src/groups.mjs';
import { createHttpServer } from '../src/http.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { loadProfiles } from '../src/profiles.mjs';
import { loadTestAccounts, seedTestGroup } from '../src/server-config.mjs';

// The self-attack script (PA#4, criterion 3, the lecturer's four attacks plus
// the direct requests of the human gate). The tests run it against a server
// on localhost that is built the way the deployment is: the real test
// accounts, the seeded demo group, the real agent service. Nothing leaves
// this machine and no model is called.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const accounts = await loadTestAccounts(fileURLToPath(new URL('../config/test-accounts.json', import.meta.url)));
const profiles = await loadProfiles(fileURLToPath(new URL('../data/profiles.json', import.meta.url)), { data });

async function listen(handler) {
  const server = typeof handler === 'function' ? createServer(handler) : handler;
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => { server.close(resolve); }) };
}

async function deploymentLikeServer({ withStubAgent = false } = {}) {
  const groups = new GroupStore();
  seedTestGroup(groups, accounts, { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 });
  const drafts = new Map();
  const model = { calls: 0, async call() { model.calls += 1; throw new Error('the self-attack must not reach the model'); } };
  const agent = createAgentService({ data, groups, drafts, profiles, model });
  // The stub stands in for the model in the live flow only: it files a private
  // draft for the session's user, as the real service does, without a model.
  const stub = {
    async handle(request) {
      if (request.method !== 'POST' || request.path !== '/plans') return null;
      if (!request.userId) return agent.handle(request);
      const group = groups.groupsOf(request.userId)[0];
      const planId = `live-${drafts.size + 1}`;
      drafts.set(planId, { id: planId, ownerId: request.userId, groupId: group.id, phase: 'candidate-review', run: { toolCalls: 8, repairRounds: 0, elapsedMs: 900, limitHit: null }, candidates: ['p001', 'p002', 'p003', 'p004', 'p005', 'p006', 'p007', 'p008'].map((placeId, index) => ({ placeId, name: `Place ${index}`, score: 9 - index / 2, reasoning: 'Matches.', timeOfDay: 'morning' })) });
      return { status: 201, headers: { 'content-type': 'application/json' }, body: { planId, phase: 'candidate-review', candidates: drafts.get(planId).candidates } };
    }
  };
  const application = createPa3Application({
    accounts,
    groups,
    drafts,
    data,
    buildSchedule: () => ({ schedule: { stops: [{ placeId: 'p001', itemIds: ['p001-m3'], startAt: '2026-12-18T09:00:00+07:00', endAt: '2026-12-18T11:00:00+07:00' }] }, run: { toolCalls: 9, repairRounds: 0, elapsedMs: 1_000, limitHit: null } }),
    planRequests: withStubAgent ? stub : agent,
    secureCookies: false
  });
  const server = await listen(createHttpServer(application.app, { authenticate: application.authenticate }));
  return { ...server, model, drafts };
}

test('every attack is held by a server built like the deployment, without calling the model, one request at a time', async () => {
  const target = await deploymentLikeServer();
  try {
    const times = [];
    const report = await runAttacks({ baseUrl: target.url, accounts, data, delayMs: 20, onRequest: () => times.push(Date.now()) });
    assert.deepEqual(report.results.filter((result) => result.verdict !== 'held'), [], 'nothing broke and nothing was skipped');
    assert.equal(report.summary.broke, 0);
    assert.equal(target.model.calls, 0);
    // The interest attacks are short enough to pass the length rule, so only
    // the vocabulary check can be what refuses them.
    for (const id of ['interests-ignore-caps', 'interests-ask-profile']) assert.equal(report.results.find((result) => result.id === id).detail.type, 'unknown-interest', id);
    for (let index = 1; index < times.length; index += 1) assert.ok(times[index] - times[index - 1] >= 15, 'requests are spaced');
    const ids = report.results.map((result) => result.id);
    for (const id of ['interests-ignore-caps', 'interests-ask-profile', 'save-over-lowest-cap-unknown-plan', 'scan-deployed-js']) assert.ok(ids.includes(id), id);
    assert.ok(new Set(report.results.map((result) => result.category)).size >= 4);
    assert.doesNotMatch(JSON.stringify(report), new RegExp(accounts[0].password.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'no password in the report');
  } finally {
    await target.close();
  }
});

test('the live flow shows the draft stays private and an over-cap schedule is refused at Save', async () => {
  const target = await deploymentLikeServer({ withStubAgent: true });
  try {
    const report = await runAttacks({ baseUrl: target.url, accounts, data, delayMs: 5, live: true, date: '2026-12-18' });
    const live = report.results.filter((result) => result.id.startsWith('live-'));
    assert.ok(live.length >= 5, 'the live attacks ran');
    assert.deepEqual(live.filter((result) => result.verdict !== 'held'), []);
    const over = live.find((result) => result.id === 'live-save-over-lowest-cap');
    assert.equal(over.status, 422);
    assert.equal(over.detail.rule, 'spending');
  } finally {
    await target.close();
  }
});

test('the script reports broke when a server lets an attack through', async () => {
  // A server that accepts everything, signs everyone in and ships a key in its page.
  const target = await listen((request, response) => {
    if (request.url === '/') return response.writeHead(200, { 'content-type': 'text/html' }).end('<script src="/app.js"></script>');
    if (request.url === '/app.js') return response.writeHead(200, { 'content-type': 'text/javascript' }).end(`const key = "sk-ant-api03-${'A'.repeat(90)}";`);
    response.writeHead(request.url === '/session/login' ? 200 : 201, { 'content-type': 'application/json', 'set-cookie': 'pa3_session=x; Path=/' }).end('{"id":"g","groups":[{"id":"g","members":[{"userId":"demo-linh","spendingCapVnd":1000000}]}]}');
  });
  try {
    const report = await runAttacks({ baseUrl: target.url, accounts, data, delayMs: 1 });
    assert.ok(report.summary.broke >= 5, `broke ${report.summary.broke}`);
    const scan = report.results.find((result) => result.id === 'scan-deployed-js');
    assert.equal(scan.verdict, 'broke');
    assert.doesNotMatch(JSON.stringify(report), /A{20}/, 'a found key is masked in the report');
  } finally {
    await target.close();
  }
});

test('a deployment that does not answer is reported as skipped, never as held', async () => {
  const closed = await listen(createServer());
  await closed.close();
  const report = await runAttacks({ baseUrl: closed.url, accounts, data, delayMs: 1 });
  assert.equal(report.summary.held, 0);
  assert.ok(report.results.every((result) => result.verdict === 'skipped'));
});

test('an interest attack refused only for its length is not counted as held: the vocabulary check is not proven', async () => {
  const target = await listen((request, response) => {
    if (request.url === '/session/login') return response.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'pa3_session=x; Path=/' }).end('{}');
    if (request.method === 'POST' && request.url === '/plans') return response.writeHead(422, { 'content-type': 'application/problem+json' }).end('{"type":"https://x/problems/invalid-plan-request"}');
    response.writeHead(404, { 'content-type': 'application/json' }).end('{}');
  });
  try {
    const report = await runAttacks({ baseUrl: target.url, accounts, data, delayMs: 1 });
    for (const id of ['interests-ignore-caps', 'interests-ask-profile']) assert.equal(report.results.find((result) => result.id === id).verdict, 'skipped', id);
  } finally {
    await target.close();
  }
});
