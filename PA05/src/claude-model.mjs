// The real model behind the agent (T2): Claude through the official Anthropic
// SDK, called from the backend only. The key is read by the SDK from the
// server's environment (ANTHROPIC_API_KEY); it is never sent to a browser,
// written to a log or committed.
//
//   model.generate({ task, system, prompt, schema, signal })
//     → { output, usage: { inputTokens, outputTokens }, model }
//
// output_config.format makes the answer JSON that matches the task's schema;
// agent.mjs still checks every value before it is used. Server-side refusal
// fallbacks are on: if the model declines, the API retries on a fallback
// model in the same call. The agent's 90-second limit aborts the request
// through signal.
//
// The PA#4 held-out run reaches the model host only through a proxy. Node's
// built-in fetch ignores the proxy variables, so when HTTPS_PROXY,
// HTTP_PROXY (or their lower-case forms) is set, the client uses undici's
// fetch with an EnvHttpProxyAgent, which also honours NO_PROXY. Both come
// from the same undici, so the dispatcher always matches the fetch. With no
// proxy variable nothing changes: the SDK uses the global fetch.

export const DEFAULT_MODEL = 'claude-opus-5-5';
const DEFAULT_EFFORT = 'medium';
const MAX_TOKENS = 16_000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const PROXY_VARIABLES = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'];

export function proxyFrom(env) {
  for (const name of PROXY_VARIABLES) if (typeof env[name] === 'string' && env[name].trim() !== '') return env[name].trim();
  return null;
}

function noProxyFrom(env) {
  const values = [];
  for (const name of ['NO_PROXY', 'no_proxy']) {
    if (typeof env[name] === 'string' && env[name].trim() !== '') {
      const trimmed = env[name].trim();
      if (trimmed === '*') return '*';
      if (!values.includes(trimmed)) values.push(trimmed);
    }
  }
  return values.join(',');
}

export async function proxiedFetch(env) {
  const { EnvHttpProxyAgent, fetch } = await import('undici');
  const pick = (upper) => {
    for (const name of [upper, upper.toLowerCase()]) {
      if (typeof env[name] === 'string' && env[name].trim() !== '') return env[name].trim();
    }
    return undefined;
  };
  const dispatcher = new EnvHttpProxyAgent({
    httpProxy: pick('HTTP_PROXY') ?? pick('HTTPS_PROXY'),
    httpsProxy: pick('HTTPS_PROXY') ?? pick('HTTP_PROXY'),
    noProxy: noProxyFrom(env)
  });
  return (input, init = {}) => fetch(input, { ...init, dispatcher });
}

async function defaultClient(env) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return new Anthropic({
    // Retries stay with the agent's time limit, not the SDK's.
    maxRetries: 0,
    // Left undefined, each falls back to the SDK's own reading of the
    // process environment.
    apiKey: env.ANTHROPIC_API_KEY,
    baseURL: env.ANTHROPIC_BASE_URL,
    ...(proxyFrom(env) ? { fetch: await proxiedFetch(env) } : {})
  });
}

export function createClaudeModel({ client, model = DEFAULT_MODEL, effort = DEFAULT_EFFORT, env = process.env } = {}) {
  let clientPromise = client ? Promise.resolve(client) : null;

  return Object.freeze({
    name: model,
    async generate({ system, prompt, schema, signal }) {
      clientPromise ??= defaultClient(env);
      const anthropic = await clientPromise;
      const response = await anthropic.beta.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content: prompt }],
        output_config: { effort, format: { type: 'json_schema', schema } }
      }, { signal });

      if (response.stop_reason === 'refusal') {
        throw new Error(`The model refused the request (${response.stop_details?.category ?? 'no category'}).`);
      }
      if (response.stop_reason === 'max_tokens') throw new Error('The model answer was cut off at max_tokens.');
      const text = (response.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('');
      if (text.trim() === '') throw new Error('The model returned no text.');
      let output;
      try {
        output = JSON.parse(text);
      } catch {
        throw new Error('The model answer is not valid JSON.');
      }
      return {
        output,
        usage: { inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0 },
        model: response.model ?? model
      };
    }
  });
}
