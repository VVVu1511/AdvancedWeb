import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpServer } from '../src/http.mjs';
import { createWebApp } from '../src/web-app.mjs';

async function withServer(assertion) {
  const api = {
    handle({ path }) {
      return {
        status: path === '/api-check' ? 200 : 404,
        headers: { 'content-type': 'application/json' },
        body: { path }
      };
    }
  };
  const server = createHttpServer(createWebApp({ api }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await assertion(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('the deployment serves the confirmation UI as HTML without JSON quoting', async () => withServer(async (url) => {
  const response = await fetch(url);
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  assert.match(body, /^<!doctype html>/);
  assert.match(body, /Choose the places worth scheduling/);
  assert.match(body, /id="sign-in-form"/);
  assert.match(body, /autocomplete="email"/);
  assert.match(body, /autocomplete="current-password"/);
  assert.match(body, /id="logout"/);
  assert.match(body, /OpenStreetMap/);
  assert.match(body, /Wikimedia/);
  assert.match(body, /Open-Meteo/);
  assert.match(body, /class="item-options"/);
  assert.match(body, /id="group-spending"/);
  assert.match(body, /id="spending-limits"/);
  assert.equal(body.startsWith('"'), false);
}));

test('the deployment serves browser assets without exposing a model key variable', async () => withServer(async (url) => {
  const script = await fetch(`${url}/app.js`);
  const source = await script.text();
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /^text\/javascript/);
  assert.doesNotMatch(source, /OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|NEXT_PUBLIC_|VITE_/);

  const styles = await fetch(`${url}/styles.css`);
  const css = await styles.text();
  assert.equal(styles.status, 200);
  assert.match(styles.headers.get('content-type'), /^text\/css/);
  const removedCardRule = css.match(/\.candidate-card\[data-decision="removed"\]\s*\{([^}]*)\}/)?.[1];
  assert.ok(removedCardRule);
  assert.doesNotMatch(removedCardRule, /opacity\s*:/);

  const formModule = await fetch(`${url}/schedule-form.mjs`);
  assert.equal(formModule.status, 200);
  const sessionModule = await fetch(`${url}/session-generation.mjs`);
  assert.equal(sessionModule.status, 200);
  const timeModule = await fetch(`${url}/src/vn-time.mjs`);
  assert.equal(timeModule.status, 200);
  const requestModule = await fetch(`${url}/trip-request-form.mjs`);
  assert.equal(requestModule.status, 200);
  assert.doesNotMatch(await requestModule.text(), /OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|NEXT_PUBLIC_|VITE_/);
}));

test('the deployment exposes a health check and delegates API requests', async () => withServer(async (url) => {
  const health = await fetch(`${url}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const delegated = await fetch(`${url}/api-check`);
  assert.equal(delegated.status, 200);
  assert.deepEqual(await delegated.json(), { path: '/api-check' });
}));
