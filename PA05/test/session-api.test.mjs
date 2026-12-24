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

test('login creates an HttpOnly same-site session and authentication returns only userId and role', async () => {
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
  assert.deepEqual(sessions.authenticate({ headers: { cookie } }), { userId: 'demo-linh', role: 'member' });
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
  assert.deepEqual(sessions.authenticate({ headers: { cookie }, body: { userId: 'attacker', role: 'admin' } }), { userId: 'demo-linh', role: 'member' });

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

// A deployment with no signup and four long-lived public demo passwords (PA3.md)
// had no limit on login attempts at all: a live probe sent 8 wrong passwords in
// a row with no delay, no lockout and no 429, then logged in correctly right
// after. These tests pin a fix: a sliding window of failed attempts per email.

test('login is refused with 429 after too many wrong attempts, and the correct password no longer works until the window passes', async () => {
  let clock = 0;
  const sessions = new SessionStore({ accounts, secureCookies: false, now: () => clock, loginLimit: { maxAttempts: 5, windowMs: 60_000 } });
  const api = createSessionApi({ sessions });
  const wrong = () => api.handle({ method: 'POST', path: '/session/login', body: { email: 'linh1@example.test', password: 'nope' }, headers: {} });
  for (let i = 0; i < 5; i += 1) {
    const response = await wrong();
    assert.equal(response.status, 401, `attempt ${i + 1} is an ordinary wrong-password refusal`);
  }
  const locked = await api.handle({ method: 'POST', path: '/session/login', body: { email: 'linh1@example.test', password: 'PA3-demo-1!' }, headers: {} });
  assert.equal(locked.status, 429, 'the 6th attempt is refused even with the right password');
  assert.equal(locked.body.type, 'https://ai-travel-planner.example/problems/login-rate-limited');
  assert.match(locked.headers['retry-after'], /^\d+$/);

  clock += 60_000;
  const after = await api.handle({ method: 'POST', path: '/session/login', body: { email: 'linh1@example.test', password: 'PA3-demo-1!' }, headers: {} });
  assert.equal(after.status, 200, 'the window passed, so the correct password works again');
});

test('a login lockout is per email: guessing against one account never blocks another', async () => {
  let clock = 0;
  const sessions = new SessionStore({ accounts, secureCookies: false, now: () => clock, loginLimit: { maxAttempts: 3, windowMs: 60_000 } });
  const api = createSessionApi({ sessions });
  for (let i = 0; i < 3; i += 1) {
    await api.handle({ method: 'POST', path: '/session/login', body: { email: 'linh1@example.test', password: 'nope' }, headers: {} });
  }
  const linhLocked = await api.handle({ method: 'POST', path: '/session/login', body: { email: 'linh1@example.test', password: 'PA3-demo-1!' }, headers: {} });
  assert.equal(linhLocked.status, 429);
  const thaiStill = await api.handle({ method: 'POST', path: '/session/login', body: { email: 'thai2@example.test', password: 'PA3-demo-2!' }, headers: {} });
  assert.equal(thaiStill.status, 200);
});

test('an unknown email is rate-limited the same way, so the limiter cannot be used to tell whether an account exists', async () => {
  let clock = 0;
  const sessions = new SessionStore({ accounts, secureCookies: false, now: () => clock, loginLimit: { maxAttempts: 2, windowMs: 60_000 } });
  const api = createSessionApi({ sessions });
  for (let i = 0; i < 2; i += 1) {
    await api.handle({ method: 'POST', path: '/session/login', body: { email: 'nobody@example.test', password: 'nope' }, headers: {} });
  }
  const third = await api.handle({ method: 'POST', path: '/session/login', body: { email: 'nobody@example.test', password: 'nope' }, headers: {} });
  assert.equal(third.status, 429);
});
