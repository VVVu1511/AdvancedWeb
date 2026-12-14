import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_MODEL, createClaudeModel } from '../src/claude-model.mjs';

// A fake Anthropic client: no network, no key. It records each request.
function fakeClient(reply) {
  const requests = [];
  return {
    requests,
    beta: { messages: { create: async (body, options) => { requests.push({ body, options }); return typeof reply === 'function' ? reply(body) : reply; } } }
  };
}

const message = (text, extra = {}) => ({
  model: 'claude-opus-5-5',
  stop_reason: 'end_turn',
  content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }],
  usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 0 },
  ...extra
});
const schema = { type: 'object', additionalProperties: false, required: ['stops'], properties: { stops: { type: 'array', items: { type: 'string' } } } };
const call = { task: 'schedule', system: 'system text', prompt: 'prompt text', schema, input: { secret: 'not sent' } };

test('the default model is Claude Opus 5.5', () => {
  assert.equal(DEFAULT_MODEL, 'claude-opus-5-5');
});

test('a request asks for JSON that matches the task schema, with refusal fallbacks', async () => {
  const client = fakeClient(message('{"stops":[]}'));
  const controller = new AbortController();
  const model = createClaudeModel({ client });
  const response = await model.generate({ ...call, signal: controller.signal });
  assert.deepEqual(response, { output: { stops: [] }, usage: { inputTokens: 1200, outputTokens: 300 }, model: 'claude-opus-5-5' });

  const [{ body, options }] = client.requests;
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.system, 'system text');
  assert.deepEqual(body.messages, [{ role: 'user', content: 'prompt text' }]);
  assert.deepEqual(body.output_config, { effort: 'medium', format: { type: 'json_schema', schema } });
  assert.deepEqual(body.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(body.fallbacks, 'default');
  assert.ok(body.max_tokens >= 8_000);
  assert.equal(options.signal, controller.signal, 'the agent can abort the call at its time limit');
  assert.doesNotMatch(JSON.stringify(body), /not sent/, 'only the rendered prompt is sent');
});

test('the model and effort can be chosen by the server configuration', async () => {
  const client = fakeClient(message('{"stops":[]}'));
  await createClaudeModel({ client, model: 'claude-haiku-5-5', effort: 'low' }).generate(call);
  assert.equal(client.requests[0].body.model, 'claude-haiku-5-5');
  assert.equal(client.requests[0].body.output_config.effort, 'low');
});

test('refusals, cut-off answers and broken JSON are errors, never partial plans', async () => {
  const refused = createClaudeModel({ client: fakeClient(message('', { stop_reason: 'refusal', stop_details: { category: null } })) });
  await assert.rejects(refused.generate(call), /refused/);
  const cut = createClaudeModel({ client: fakeClient(message('{"stops":[', { stop_reason: 'max_tokens' })) });
  await assert.rejects(cut.generate(call), /max_tokens/);
  const broken = createClaudeModel({ client: fakeClient(message('not json')) });
  await assert.rejects(broken.generate(call), /JSON/);
  const empty = createClaudeModel({ client: fakeClient(message('', { content: [] })) });
  await assert.rejects(empty.generate(call), /no text/);
});

test('without an injected client the key is read on the server only, when the first call is made', () => {
  assert.doesNotThrow(() => createClaudeModel({}), 'creating the model reads no key and loads no SDK');
});
