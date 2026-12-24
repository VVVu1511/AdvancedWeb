import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createClaudeModel, proxyFrom } from '../src/claude-model.mjs';

// PA#4 held-out run: "The container has no network except a proxy that lets
// it reach only the model host your README names." Node's built-in fetch
// ignores HTTPS_PROXY, so without proxy support every model call would fail
// there. These tests run a proxy on localhost and send the model call to a
// host under .invalid, which never resolves: the call can only reach the
// proxy if the client routes through it. Nothing leaves this machine.

const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy',
];

function isProxyEnvKey(key) {
  return /^(https?|all|no)_proxy$/i.test(key);
}

async function withIsolatedEnv(overrides, fn) {
  const savedProxy = [];
  for (const [key, value] of Object.entries(process.env)) {
    if (isProxyEnvKey(key)) {
      savedProxy.push([key, value]);
      delete process.env[key];
    }
  }
  for (const key of PROXY_ENV_KEYS) delete process.env[key];

  const extraKeys = Object.keys(overrides).filter((key) => !isProxyEnvKey(key));
  const savedExtra = new Map();
  for (const key of extraKeys) {
    if (Object.hasOwn(process.env, key)) savedExtra.set(key, process.env[key]);
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    return await fn();
  } finally {
    for (const key of Object.keys(process.env)) {
      if (isProxyEnvKey(key)) delete process.env[key];
    }
    for (const key of PROXY_ENV_KEYS) delete process.env[key];
    for (const [key, value] of savedProxy) process.env[key] = value;
    for (const key of extraKeys) {
      if (savedExtra.has(key)) process.env[key] = savedExtra.get(key);
      else delete process.env[key];
    }
  }
}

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
const notMissingSdk = (err) => err?.code !== 'ERR_MODULE_NOT_FOUND';

test('with HTTPS_PROXY set, the model call goes through that proxy to the model host', async () => {
  await withIsolatedEnv({}, async () => {
    const proxy = await startProxy();
    try {
      const model = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: proxy.url } });
      await assert.rejects(model.generate(call), notMissingSdk);
      assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443']);
    } finally {
      await proxy.close();
    }
  });
});

test('the lower-case https_proxy and HTTP_PROXY are read too', async () => {
  await withIsolatedEnv({}, async () => {
    for (const name of ['https_proxy', 'HTTP_PROXY']) {
      const proxy = await startProxy();
      try {
        const model = createClaudeModel({ env: { ...baseEnv, [name]: proxy.url } });
        await assert.rejects(model.generate(call), notMissingSdk);
        assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443'], name);
      } finally {
        await proxy.close();
      }
    }
  });
});

test('NO_PROXY keeps a host off the proxy, and no proxy variable means a direct call', async () => {
  await withIsolatedEnv({}, async () => {
    const proxy = await startProxy();
    try {
      const bypassed = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: proxy.url, NO_PROXY: 'api.anthropic.invalid' } });
      await assert.rejects(bypassed.generate(call), notMissingSdk);
      const direct = createClaudeModel({ env: { ...baseEnv } });
      await assert.rejects(direct.generate(call), notMissingSdk);
      assert.deepEqual(proxy.connects, []);
    } finally {
      await proxy.close();
    }
  });
});

test('lower-case http_proxy, empty upper-case overrides, and NO_PROXY variants work consistently', async () => {
  await withIsolatedEnv({}, async () => {
    const proxy = await startProxy();
    try {
      const lowerHttp = createClaudeModel({ env: { ...baseEnv, http_proxy: proxy.url } });
      await assert.rejects(lowerHttp.generate(call), notMissingSdk);
      assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443']);

      const emptyUpper = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: '  ', https_proxy: proxy.url } });
      await assert.rejects(emptyUpper.generate(call), notMissingSdk);
      assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443', 'api.anthropic.invalid:443']);

      const lowerNoProxy = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: proxy.url, no_proxy: 'api.anthropic.invalid' } });
      await assert.rejects(lowerNoProxy.generate(call), notMissingSdk);

      const wildcardNoProxy = createClaudeModel({ env: { ...baseEnv, HTTPS_PROXY: proxy.url, NO_PROXY: '*' } });
      await assert.rejects(wildcardNoProxy.generate(call), notMissingSdk);

      const mixedNoProxy = createClaudeModel({
        env: { ...baseEnv, HTTPS_PROXY: proxy.url, NO_PROXY: 'localhost', no_proxy: 'api.anthropic.invalid' },
      });
      await assert.rejects(mixedNoProxy.generate(call), notMissingSdk);

      assert.equal(proxy.connects.length, 2);
    } finally {
      await proxy.close();
    }
  });
});

test('default env reads isolated process.env proxy settings and restores original environment', async () => {
  const preExisting = {
    HTTP_PROXY: process.env.HTTP_PROXY,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    ALL_PROXY: process.env.ALL_PROXY,
    NO_PROXY: process.env.NO_PROXY,
  };
  await withIsolatedEnv({
    HTTP_PROXY: 'http://stale-http.invalid:8080',
    HTTPS_PROXY: 'http://stale-https.invalid:8080',
    ALL_PROXY: 'http://stale-all.invalid:8080',
    NO_PROXY: '*',
  }, async () => {
    for (const varName of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
      await withIsolatedEnv({ ...baseEnv }, async () => {
        const proxy = await startProxy();
        try {
          process.env[varName] = proxy.url;
          assert.equal(proxyFrom(process.env), proxy.url);
          const model = createClaudeModel();
          await assert.rejects(model.generate(call), notMissingSdk);
          assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443'], varName);

          process.env.no_proxy = 'api.anthropic.invalid';
          const bypassed = createClaudeModel();
          await assert.rejects(bypassed.generate(call), notMissingSdk);
          assert.deepEqual(proxy.connects, ['api.anthropic.invalid:443'], `${varName} + no_proxy`);
        } finally {
          await proxy.close();
        }
      });
    }
    assert.equal(process.env.HTTP_PROXY, 'http://stale-http.invalid:8080');
    assert.equal(process.env.HTTPS_PROXY, 'http://stale-https.invalid:8080');
    assert.equal(process.env.ALL_PROXY, 'http://stale-all.invalid:8080');
    assert.equal(process.env.NO_PROXY, '*');
  });
  assert.equal(process.env.HTTP_PROXY, preExisting.HTTP_PROXY);
  assert.equal(process.env.HTTPS_PROXY, preExisting.HTTPS_PROXY);
  assert.equal(process.env.ALL_PROXY, preExisting.ALL_PROXY);
  assert.equal(process.env.NO_PROXY, preExisting.NO_PROXY);
});
