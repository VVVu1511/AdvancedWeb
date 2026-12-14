import assert from 'node:assert/strict';
import test from 'node:test';
import { SessionRequestScope, logoutSession } from '../public/session-generation.mjs';

test('renewing the session aborts old requests and makes their generation stale', async () => {
  let capturedSignal;
  const scope = new SessionRequestScope((_url, options) => {
    capturedSignal = options.signal;
    return new Promise(() => {});
  });
  const firstGeneration = scope.renew();
  scope.fetch('/plans/private', {}, firstGeneration);

  const secondGeneration = scope.renew();
  assert.equal(capturedSignal.aborted, true);
  assert.equal(scope.isCurrent(firstGeneration), false);
  assert.equal(scope.isCurrent(secondGeneration), true);
});

test('logout reports failure without claiming the session ended', async () => {
  assert.equal(await logoutSession(async () => ({ ok: false })), false);
  assert.equal(await logoutSession(async () => { throw new Error('offline'); }), false);
  assert.equal(await logoutSession(async () => ({ ok: true })), true);
});
