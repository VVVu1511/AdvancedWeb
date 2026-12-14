import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createClaudeModel } from '../src/claude-model.mjs';

// PA#4 held-out run: "The container has no network except a proxy that lets
// it reach only the model host your README names." Node's built-in fetch
// ignores HTTPS_PROXY, so without proxy support every model call would fail
// there. These tests run a proxy on localhost and send the model call to a
// host under .invalid, which never resolves: the call can only reach the
// proxy if the client routes through it. Nothing leaves this machine.

async function startProxy() {
  const connects = [];
  const server = createServer((request, response) => { response.writeHead(502).end(); });
  server.on('connect', (request, socket) => {
    connects.push(request.url);
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { connects, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => { server.close(resolve); }) };
}

const call = { task: 'score', system: 'system text', prompt: 'prompt text', schema: { type: 'object', additionalProperties: false, properties: {} } };
const baseEnv = { ANTHROPIC_API_KEY: 'test-key-not-real', ANTHROPIC_BASE_URL: 'https://api.anthropic.invalid' };

test('with HTTPS_PROXY set, the model call goes through that proxy to the model host', async () => {
  const proxy = await startProxy();
  try {
    const model = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: proxy.url } });
    await assert.rejects(model.generate(call));
    assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443']);
  } finally {
    await proxy.close();
  }
});

test('the lower-case https_proxy and HTTP_PROXY are read too', async () => {
  for (const name of ['https_proxy', 'HTTP_PROXY']) {
    const proxy = await startProxy();
    try {
      const model = createClaudeModel({ env: { ...baseEnv, [name]: proxy.url } });
      await assert.rejects(model.generate(call));
      assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443'], name);
    } finally {
      await proxy.close();
    }
  }
});

test('NO_PROXY keeps a host off the proxy, and no proxy variable means a direct call', async () => {
  const proxy = await startProxy();
  try {
    const bypassed = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: proxy.url, NO_PROXY: 'api.anthropic.invalid' } });
    await assert.rejects(bypassed.generate(call));
    const direct = createClaudeModel({ env: { ...baseEnv } });
    await assert.rejects(direct.generate(call));
    assert.deepEqual(proxy.connects, []);
  } finally {
    await proxy.close();
  }
});
