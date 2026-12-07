import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { createHttpServer } from '../src/http.mjs';

async function withServer(app, options, assertion) {
  const server = createHttpServer(app, options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await assertion(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('the HTTP boundary does not accept a client-supplied user id as an identity', async () => withServer({
  handle({ userId }) {
    return { status: userId ? 200 : 401, headers: { 'content-type': 'application/json' }, body: { userId: userId ?? null } };
  }
}, undefined, async (url) => {
  const response = await fetch(url, { headers: { authorization: 'Bearer user:vu' } });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).userId, null);
}));

test('streamed bodies over the configured limit receive 413 before the app is called', async () => {
  let calls = 0;
  await withServer({ handle() { calls += 1; return { status: 200, headers: {}, body: {} }; } }, { maxBodyBytes: 4 }, async (url) => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123'));
        controller.enqueue(new TextEncoder().encode('45'));
        controller.close();
      }
    });
    const response = await fetch(url, { method: 'POST', body, duplex: 'half' });
    assert.equal(response.status, 413);
    assert.equal((await response.clone().json()).type, 'https://ai-travel-planner.example/problems/payload-too-large');
    assert.equal(calls, 0);
  });
});

test('application failures return a controlled response', async () => withServer({
  handle() { throw new Error('internal detail'); }
}, undefined, async (url) => {
  const response = await fetch(url);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { status: 500, type: 'https://ai-travel-planner.example/problems/internal-server-error', title: 'Request failed', detail: 'The request could not be processed.' });
}));

test('an aborted request is not passed to the app', async () => {
  let calls = 0;
  await withServer({ handle() { calls += 1; return { status: 200, headers: {}, body: {} }; } }, undefined, async (url) => {
    await new Promise((resolve) => {
      const request = httpRequest(url, { method: 'POST' });
      request.on('error', resolve);
      request.write('{');
      request.destroy();
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(calls, 0);
  });
});
