import { createClaudeModel } from './claude-model.mjs';
import { GEMINI_HOST, createGeminiModel } from './gemini-model.mjs';

// Which model the agent calls, from the environment of the server or of the
// agent command (and of marking.env in the held-out run):
//
//   ATP_PROVIDER   gemini | anthropic. Without it: gemini when GEMINI_API_KEY
//                  (or GOOGLE_API_KEY) is set, else anthropic when
//                  ANTHROPIC_API_KEY is set, else gemini.
//   ATP_MODEL      the model id; each provider has its own default.

export function providerFrom(env = process.env) {
  const chosen = env.ATP_PROVIDER?.trim();
  if (chosen) {
    if (chosen !== 'gemini' && chosen !== 'anthropic') throw new Error(`ATP_PROVIDER must be gemini or anthropic, not ${JSON.stringify(chosen)}.`);
    return chosen;
  }
  if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) return 'gemini';
  if (env.ANTHROPIC_API_KEY) return 'anthropic';
  return 'gemini';
}

export function createModel({ env = process.env, model } = {}) {
  const id = model || env.ATP_MODEL || undefined;
  return providerFrom(env) === 'gemini' ? createGeminiModel({ model: id, env }) : createClaudeModel({ model: id, env });
}

export const modelHost = (env = process.env) => (providerFrom(env) === 'gemini' ? GEMINI_HOST : 'api.anthropic.com');

// The variable that holds the key of the chosen provider.
export const keyVariable = (env = process.env) => (providerFrom(env) === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY');
