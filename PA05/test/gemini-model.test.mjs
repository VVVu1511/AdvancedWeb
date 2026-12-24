import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_GEMINI_MODEL, GEMINI_HOST, createGeminiModel } from '../src/gemini-model.mjs';

// A fake fetch: no network, no key. It records each request.
function fakeFetch(reply, status = 200) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    const body = typeof reply === 'function' ? reply() : reply;
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return { fetch, requests };
}

const answer = (text, extra = {}) => ({
  candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', ...extra.candidate }],
  usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, ...extra.usage },
  modelVersion: 'gemini-3.5-flash-lite',
  ...extra.top
});
const schema = { type: 'object', additionalProperties: false, required: ['stops'], properties: { stops: { type: 'array', items: { type: 'string' } } } };
const call = { task: 'schedule', system: 'system text', prompt: 'prompt text', schema, input: { secret: 'not sent' } };
const KEY = 'test-key-not-real-1234567890';
const env = { GEMINI_API_KEY: KEY };

test('the default model is gemini-3.5-flash-lite and the host is generativelanguage.googleapis.com', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(GEMINI_HOST, 'generativelanguage.googleapis.com');
});

test('a request asks for JSON that matches the task schema; the key travels in a header, never in the URL or the body', async () => {
  const { fetch, requests } = fakeFetch(answer('{"stops":[]}'));
  const controller = new AbortController();
  const response = await createGeminiModel({ fetch, env }).generate({ ...call, signal: controller.signal });
  assert.deepEqual(response, { output: { stops: [] }, usage: { inputTokens: 1200, outputTokens: 300 }, model: 'gemini-3.5-flash-lite' });

  const [{ url, init }] = requests;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-goog-api-key'], KEY);
  assert.doesNotMatch(url, new RegExp(KEY));
  assert.doesNotMatch(init.body, new RegExp(KEY));
  const body = JSON.parse(init.body);
  assert.deepEqual(body.systemInstruction, { parts: [{ text: 'system text' }] });
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'prompt text' }] }]);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(body.generationConfig.responseJsonSchema, schema);
  assert.ok(body.generationConfig.maxOutputTokens >= 8_000);
  assert.equal(init.signal, controller.signal, 'the agent can abort the call at its time limit');
  assert.doesNotMatch(init.body, /not sent/, 'only the rendered prompt is sent');
});

test('the model can be chosen by the server configuration', async () => {
  const { fetch, requests } = fakeFetch(answer('{"stops":[]}'));
  await createGeminiModel({ fetch, env, model: 'gemini-3.5-flash' }).generate(call);
  assert.match(requests[0].url, /models\/gemini-3\.5-flash:generateContent$/);
});

test('thinking parts are not part of the answer, and their tokens are counted as output', async () => {
  const reply = answer('', {
    candidate: { content: { role: 'model', parts: [{ text: 'thinking aloud', thought: true }, { text: '{"stops":["a"]}' }] } },
    usage: { thoughtsTokenCount: 700 }
  });
  const response = await createGeminiModel({ fetch: fakeFetch(reply).fetch, env }).generate(call);
  assert.deepEqual(response.output, { stops: ['a'] });
  assert.deepEqual(response.usage, { inputTokens: 1200, outputTokens: 1000 });
});

test('refusals, cut-off answers and broken JSON are errors, never partial plans', async () => {
  const run = (reply, status) => createGeminiModel({ fetch: fakeFetch(reply, status).fetch, env }).generate(call);
  await assert.rejects(run(answer('', { candidate: { finishReason: 'SAFETY', content: { parts: [] } } })), /refused/);
  await assert.rejects(run({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }), /refused/);
  await assert.rejects(run(answer('{"stops":[', { candidate: { finishReason: 'MAX_TOKENS' } })), /cut off/);
  await assert.rejects(run(answer('not json')), /JSON/);
  await assert.rejects(run(answer('', { candidate: { content: { parts: [] } } })), /no text/);
  await assert.rejects(run({ candidates: [] }), /no answer/);
});

test('an HTTP error names the status and the API message, and never the key', async () => {
  const run = (status, error) => createGeminiModel({ fetch: fakeFetch({ error }, status).fetch, env }).generate(call);
  await assert.rejects(run(429, { code: 429, status: 'RESOURCE_EXHAUSTED', message: `Quota exceeded for key ${KEY}` }), (error) => /429/.test(error.message) && /RESOURCE_EXHAUSTED/.test(error.message) && !error.message.includes(KEY));
  await assert.rejects(run(400, { message: 'API key not valid.' }), /400.*API key not valid/);
  const html = createGeminiModel({ fetch: fakeFetch('<html>bad gateway</html>', 502).fetch, env });
  await assert.rejects(html.generate(call), /502/);
});

test('without a key, creating the model works and the first call says which variable is missing', async () => {
  const model = createGeminiModel({ fetch: fakeFetch(answer('{}')).fetch, env: {} });
  await assert.rejects(model.generate(call), /GEMINI_API_KEY/);
});

test('GOOGLE_API_KEY is accepted when GEMINI_API_KEY is not set', async () => {
  const { fetch, requests } = fakeFetch(answer('{"stops":[]}'));
  await createGeminiModel({ fetch, env: { GOOGLE_API_KEY: KEY } }).generate(call);
  assert.equal(requests[0].init.headers['x-goog-api-key'], KEY);
});

// Transient API errors: the free tier answers 503 "high demand" and 429 at
// times, and the CI gate went red on one (run 49974337665). The adapter waits
// and tries again, within the agent's time limit; a wrong request is not retried.
function sequence(replies) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    const { status, body, headers = {} } = replies[Math.min(requests.length - 1, replies.length - 1)];
    return { ok: status < 300, status, headers: { get: (name) => headers[name.toLowerCase()] ?? null }, text: async () => JSON.stringify(body) };
  };
  return { fetch, requests };
}
const busy = { status: 503, body: { error: { code: 503, status: 'UNAVAILABLE', message: 'This model is currently experiencing high demand.' } } };
const good = { status: 200, body: answer('{"stops":[]}') };

test('a 503 or 429 is retried after a wait, and the call then succeeds', async () => {
  for (const first of [busy, { status: 429, body: { error: { status: 'RESOURCE_EXHAUSTED', message: 'rate' } }, headers: { 'retry-after': '3' } }]) {
    const { fetch, requests } = sequence([first, busy, good]);
    const waits = [];
    const response = await createGeminiModel({ fetch, env, sleep: async (ms) => { waits.push(ms); } }).generate(call);
    assert.deepEqual(response.output, { stops: [] });
    assert.equal(requests.length, 3);
    assert.equal(waits.length, 2);
    assert.ok(waits[1] > waits[0] || waits[0] >= 3_000, 'the waits grow, or follow Retry-After');
  }
});

// The free tier's 429, as the gate on main got it (run 51537662066): 15 requests
// a minute. The wait is in the body, not in a Retry-After header.
const rateLimited = (delay, { quotaId = 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', info = true } = {}) => ({ status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: `You exceeded your current quota. Please retry in ${delay}s.`, details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId }] }, ...(info ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: `${Math.floor(delay)}s` }] : [])] } } });
async function waitsFor(replies, extra = {}) {
  const { fetch, requests } = sequence(replies);
  const waits = [];
  const model = createGeminiModel({ fetch, env, sleep: async (ms) => { waits.push(ms); } });
  const outcome = await model.generate({ ...call, ...extra }).then(() => 'ok', (error) => error.message);
  return { waits, calls: requests.length, outcome };
}

test('a rate limit is waited out for as long as the API says', async () => {
  for (const reply of [rateLimited(34.07), rateLimited(34.07, { info: false })]) {
    const { waits, calls, outcome } = await waitsFor([reply, good], { budgetMs: 45_000 });
    assert.deepEqual([outcome, calls], ['ok', 2]);
    assert.ok(waits[0] >= 34_070 && waits[0] < 37_000, String(waits[0]));
  }
});

test('a wait that cannot end in time, or a daily quota, is given up at once', async () => {
  for (const reply of [rateLimited(50), rateLimited(41), rateLimited(5, { quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' })]) {
    const { waits, calls, outcome } = await waitsFor([reply, good], { budgetMs: 45_000 });
    assert.deepEqual([waits, calls], [[], 1]);
    assert.match(outcome, /429/);
  }
});

test('after the retries are used the error is reported with its status', async () => {
  const { fetch, requests } = sequence([busy]);
  await assert.rejects(createGeminiModel({ fetch, env, sleep: async () => {} }).generate(call), /503.*UNAVAILABLE/);
  assert.equal(requests.length, 4, 'one call and three retries');
});

test('a wrong request or a bad key is not retried', async () => {
  for (const status of [400, 401, 403, 404]) {
    const { fetch, requests } = sequence([{ status, body: { error: { message: 'no' } } }, good]);
    await assert.rejects(createGeminiModel({ fetch, env, sleep: async () => { throw new Error('must not wait'); } }).generate(call), new RegExp(String(status)));
    assert.equal(requests.length, 1, String(status));
  }
});

test('the agent time limit stops the waiting: an aborted call is not retried', async () => {
  const controller = new AbortController();
  const { fetch, requests } = sequence([busy, good]);
  const model = createGeminiModel({ fetch, env, sleep: async () => { controller.abort(); } });
  await assert.rejects(model.generate({ ...call, signal: controller.signal }));
  assert.equal(requests.length, 1);
});

test('a network error is retried too', async () => {
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError('fetch failed');
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(answer('{"stops":[]}')) };
  };
  const response = await createGeminiModel({ fetch, env, sleep: async () => {} }).generate(call);
  assert.deepEqual(response.output, { stops: [] });
  assert.equal(calls, 2);
});
