import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeature } from '../src/features/version.mjs';

test('/version returns the deployed commit without authentication or caching', () => {
  const feature = createFeature({ env: { ATP_COMMIT: 'abc123' } });
  const response = feature.handle({ method: 'GET', path: '/version', userId: null });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { commit: 'abc123' });
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('/version is read-only and local development is explicit', () => {
  const feature = createFeature({ env: {} });
  assert.deepEqual(feature.handle({ method: 'GET', path: '/version' }).body, { commit: 'development' });
  assert.equal(feature.handle({ method: 'POST', path: '/version' }).status, 405);
  assert.equal(feature.handle({ method: 'GET', path: '/version/other' }), null);
});
