import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionApi, SessionStore } from '../src/session-api.mjs';

const accounts = [
  { userId: 'demo-linh', email: 'linh1@example.test', password: 'PA3-demo-1!' },
  { userId: 'demo-thai', email: 'thai2@example.test', password: 'PA3-demo-2!' }
];

function fixture() {
  const sessions = new SessionStore({ accounts, secureCookies: true, now: () => 1_000 });
  return { sessions, api: createSessionApi({ sessions }) };
}

test('login creates an HttpOnly same-site session and authentication returns only userId', async () => {
  const { sessions, api } = fixture();
  const response = await api.handle({
    method: 'POST',
    path: '/session/login',
    body: { email: 'linh1@example.test', password: 'PA3-demo-1!' },
    headers: {}
  });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { userId: 'demo-linh' });
  assert.match(response.headers['set-cookie'], /^pa3_session=/);
  assert.match(response.headers['set-cookie'], /HttpOnly/);
  assert.match(response.headers['set-cookie'], /SameSite=Lax/);
  assert.match(response.headers['set-cookie'], /Secure/);

  const cookie = response.headers['set-cookie'].split(';')[0];
  assert.deepEqual(sessions.authenticate({ headers: { cookie } }), { userId: 'demo-linh' });
});

test('login rejects unknown accounts and wrong passwords with the same response', async () => {
  const { api } = fixture();
  for (const body of [
    { email: 'unknown@example.test', password: 'PA3-demo-1!' },
    { email: 'linh1@example.test', password: 'wrong-password' }
  ]) {
    const response = await api.handle({ method: 'POST', path: '/session/login', body, headers: {} });
    assert.equal(response.status, 401);
    assert.equal(response.body.type, 'https://ai-travel-planner.example/problems/invalid-credentials');
  }
});

test('session identity ignores request bodies and logout invalidates the cookie', async () => {
  const { sessions, api } = fixture();
  const login = await api.handle({
    method: 'POST',
    path: '/session/login',
    body: { email: 'linh1@example.test', password: 'PA3-demo-1!', userId: 'attacker' },
    headers: {}
  });
  const cookie = login.headers['set-cookie'].split(';')[0];
  assert.deepEqual(sessions.authenticate({ headers: { cookie }, body: { userId: 'attacker' } }), { userId: 'demo-linh' });

  const logout = await api.handle({ method: 'POST', path: '/session/logout', headers: { cookie } });
  assert.equal(logout.status, 204);
  assert.match(logout.headers['set-cookie'], /Max-Age=0/);
  assert.equal(sessions.authenticate({ headers: { cookie } }), null);
});

test('login uses asynchronous password work', async () => {
  const { sessions } = fixture();
  const login = sessions.login('linh1@example.test', 'PA3-demo-1!');
  assert.equal(login instanceof Promise, true);
  assert.equal((await login).userId, 'demo-linh');
});

test('expired sessions are rejected and swept during a later login', async () => {
  let current = 1_000;
  const sessions = new SessionStore({ accounts, ttlMs: 50, secureCookies: false, now: () => current });
  const { cookie } = await sessions.login('linh1@example.test', 'PA3-demo-1!');
  current = 1_051;
  assert.equal(sessions.authenticate({ headers: { cookie } }), null);
  await sessions.login('thai2@example.test', 'PA3-demo-2!');
  assert.equal(sessions.size, 1);
});
