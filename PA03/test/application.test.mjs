import assert from 'node:assert/strict';
import test from 'node:test';
import { createPa3Application } from '../src/application.mjs';
import { GroupStore } from '../src/groups.mjs';
import { createHttpServer } from '../src/http.mjs';

const accounts = [
  { userId: 'linh', email: 'linh1@example.test', password: 'PA3-demo-1!' },
  { userId: 'thai', email: 'thai2@example.test', password: 'PA3-demo-2!' }
];

async function withServer(assertion, { planRequests } = {}) {
  const groups = new GroupStore();
  const { id: groupId, inviteToken } = groups.create({ ownerId: 'linh', totalCapVnd: 1_000_000 });
  groups.join(inviteToken, 'thai');
  const drafts = new Map([['plan-1', {
    id: 'plan-1',
    ownerId: 'linh',
    groupId,
    phase: 'candidate-review',
    candidates: Array.from({ length: 8 }, (_, index) => ({
      placeId: `place-${index + 1}`,
      name: `Place ${index + 1}`,
      score: 10 - index,
      reasoning: `Reason ${index + 1}.`
    }))
  }]]);
  const application = createPa3Application({
    accounts,
    groups,
    drafts,
    buildSchedule: () => { throw new Error('not used'); },
    planRequests,
    secureCookies: false
  });
  const server = createHttpServer(application.app, { authenticate: application.authenticate });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await assertion(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

async function login(url, email, password) {
  const response = await fetch(`${url}/session/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  return response.headers.get('set-cookie').split(';')[0];
}

test('the composed app authenticates the owner and keeps the draft hidden from another member', async () => withServer(async (url) => {
  assert.equal((await fetch(`${url}/plans/plan-1/candidates`)).status, 401);

  const ownerCookie = await login(url, 'linh1@example.test', 'PA3-demo-1!');
  const session = await fetch(`${url}/session`, { headers: { cookie: ownerCookie } });
  assert.equal(session.status, 200);
  assert.deepEqual(await session.json(), { userId: 'linh' });
  const owner = await fetch(`${url}/plans/plan-1/candidates`, { headers: { cookie: ownerCookie } });
  assert.equal(owner.status, 200);
  assert.equal((await owner.json()).candidates.length, 8);

  const memberCookie = await login(url, 'thai2@example.test', 'PA3-demo-2!');
  assert.equal((await fetch(`${url}/plans/plan-1/candidates`, { headers: { cookie: memberCookie } })).status, 404);
}));

test('the composed app serves the browser and routes group requests through the same session', async () => withServer(async (url) => {
  assert.equal((await fetch(url)).status, 200);
  const ownerCookie = await login(url, 'linh1@example.test', 'PA3-demo-1!');
  const created = await fetch(`${url}/groups`, {
    method: 'POST',
    headers: { cookie: ownerCookie, 'content-type': 'application/json' },
    body: JSON.stringify({ totalCapVnd: 500_000 })
  });
  assert.equal(created.status, 201);
}));

test('POST /plans reaches the agent service with the session user, not a body field', async () => {
  const seen = [];
  const planRequests = {
    async handle(request) {
      if (request.method !== 'POST' || request.path !== '/plans') return null;
      seen.push({ userId: request.userId, body: request.body });
      if (!request.userId) return { status: 401, headers: { 'content-type': 'application/problem+json' }, body: { status: 401 } };
      return { status: 201, headers: { 'content-type': 'application/json' }, body: { planId: 'new-plan' } };
    }
  };
  await withServer(async (url) => {
    assert.equal((await fetch(`${url}/plans`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
    const cookie = await login(url, 'thai2@example.test', 'PA3-demo-2!');
    const created = await fetch(`${url}/plans`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ party: 'group', request: { dates: ['2026-12-18'] }, userId: 'linh' })
    });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { planId: 'new-plan' });
    assert.equal(seen.at(-1).userId, 'thai');
    assert.equal((await fetch(`${url}/plans/plan-1/candidates`, { headers: { cookie } })).status, 404, 'the other routes are unchanged');
  }, { planRequests });
});

test('without the agent integration POST /plans answers 503', async () => withServer(async (url) => {
  const cookie = await login(url, 'linh1@example.test', 'PA3-demo-1!');
  const response = await fetch(`${url}/plans`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(response.status, 503);
}));
