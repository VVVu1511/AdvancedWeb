import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createGeminiModel } from '../src/gemini-model.mjs';

// The held-out container reaches the model host only through a proxy
// (HTTPS_PROXY). The Gemini call must go through it, as the Claude call does
// (test/model-proxy.test.mjs). The model host is a .invalid name that never
// resolves, so the call can only reach the proxy if the client routes through
// it; nothing leaves this machine.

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
// The proxy refuses every connection; no retry, so each name makes one CONNECT.
const noRetry = { retries: 0, delayMs: 0, maxDelayMs: 0 };
const baseEnv = { GEMINI_API_KEY: 'test-key-not-real', GEMINI_BASE_URL: 'https://gemini.invalid' };

test('with HTTPS_PROXY set, the Gemini call goes through that proxy to the model host', async () => {
  for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY']) {
    const proxy = await startProxy();
    try {
      await assert.rejects(createGeminiModel({ retry: noRetry, env: { ...baseEnv, [name]: proxy.url } }).generate(call));
      assert.deepEqual(proxy.connects, ['gemini.invalid:443'], name);
    } finally {
      await proxy.close();
    }
  }
});

test('NO_PROXY keeps the model host off the proxy', async () => {
  const proxy = await startProxy();
  try {
    await assert.rejects(createGeminiModel({ retry: noRetry, env: { ...baseEnv, HTTPS_PROXY: proxy.url, NO_PROXY: 'gemini.invalid' } }).generate(call));
    assert.deepEqual(proxy.connects, []);
  } finally {
    await proxy.close();
  }
});

test('GEMINI_BASE_URL sets the host of the request', async () => {
  const urls = [];
  const fetch = async (url) => { urls.push(String(url)); return { ok: true, status: 200, text: async () => '{"candidates":[{"content":{"parts":[{"text":"{}"}]},"finishReason":"STOP"}]}' }; };
  await createGeminiModel({ fetch, env: baseEnv }).generate(call);
  assert.equal(urls[0], 'https://gemini.invalid/v1beta/models/gemini-3.5-flash-lite:generateContent');
});
