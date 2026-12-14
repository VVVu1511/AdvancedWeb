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

export const DEFAULT_MODEL = 'claude-opus-5-5';
const DEFAULT_EFFORT = 'medium';
const MAX_TOKENS = 16_000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

async function defaultClient() {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // Retries stay with the agent's time limit, not the SDK's.
  return new Anthropic({ maxRetries: 0 });
}

export function createClaudeModel({ client, model = DEFAULT_MODEL, effort = DEFAULT_EFFORT } = {}) {
  let clientPromise = client ? Promise.resolve(client) : null;

  return Object.freeze({
    name: model,
    async generate({ system, prompt, schema, signal }) {
      clientPromise ??= defaultClient();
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
