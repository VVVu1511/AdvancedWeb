import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_MODEL } from '../src/claude-model.mjs';
import { DEFAULT_GEMINI_MODEL } from '../src/gemini-model.mjs';
import { createModel, modelHost, providerFrom } from '../src/model-factory.mjs';

test('Gemini is the provider when its key is set, Claude when only an Anthropic key is set', () => {
  assert.equal(providerFrom({ GEMINI_API_KEY: 'k' }), 'gemini');
  assert.equal(providerFrom({ GOOGLE_API_KEY: 'k' }), 'gemini');
  assert.equal(providerFrom({ ANTHROPIC_API_KEY: 'k' }), 'anthropic');
  assert.equal(providerFrom({ GEMINI_API_KEY: 'k', ANTHROPIC_API_KEY: 'k' }), 'gemini');
  assert.equal(providerFrom({}), 'gemini', 'with no key the default is Gemini and its first call names the missing variable');
});

test('ATP_PROVIDER overrides the key-based choice, and an unknown provider is an error', () => {
  assert.equal(providerFrom({ ATP_PROVIDER: 'anthropic', GEMINI_API_KEY: 'k' }), 'anthropic');
  assert.equal(providerFrom({ ATP_PROVIDER: 'gemini', ANTHROPIC_API_KEY: 'k' }), 'gemini');
  assert.throws(() => providerFrom({ ATP_PROVIDER: 'other' }), /ATP_PROVIDER/);
});

test('each provider gets its own default model, and a chosen model id is passed on', () => {
  assert.equal(createModel({ env: { GEMINI_API_KEY: 'k' } }).name, DEFAULT_GEMINI_MODEL);
  assert.equal(createModel({ env: { ANTHROPIC_API_KEY: 'k' } }).name, DEFAULT_MODEL);
  assert.equal(createModel({ env: { GEMINI_API_KEY: 'k' }, model: 'gemini-3.5-flash' }).name, 'gemini-3.5-flash');
  assert.equal(createModel({ env: { ATP_PROVIDER: 'anthropic' }, model: 'claude-haiku-5-5' }).name, 'claude-haiku-5-5');
});

test('the model host the held-out run must reach follows the provider', () => {
  assert.equal(modelHost({ GEMINI_API_KEY: 'k' }), 'generativelanguage.googleapis.com');
  assert.equal(modelHost({ ANTHROPIC_API_KEY: 'k' }), 'api.anthropic.com');
});
