// List prices in USD for a million tokens, to price a plan from its measured
// tokens. Gemini: https://ai.google.dev/gemini-api/docs/pricing, paid tier,
// read on 22/12/2026; the output price includes thinking tokens. The free tier
// bills nothing, so for it this is what the same calls would cost.
export const MODEL_PRICES_USD_PER_MTOK = Object.freeze({
  'gemini-3.5-flash-lite': Object.freeze({ input: 0.3, output: 2.5 }),
  'gemini-2.5-flash-lite': Object.freeze({ input: 0.1, output: 0.4 }),
  'claude-opus-5-5': Object.freeze({ input: 4, output: 20 }),
  'claude-sonnet-5-5': Object.freeze({ input: 2, output: 10 }),
  'claude-haiku-5-5': Object.freeze({ input: 0.1, output: 0.5 })
});

// null when the model has no known price or the call reported no tokens: an
// unknown cost is never shown as zero.
export function costUsd(model, usage) {
  const price = MODEL_PRICES_USD_PER_MTOK[model];
  if (!price || !usage) return null;
  return Number((((usage.inputTokens ?? 0) * price.input + (usage.outputTokens ?? 0) * price.output) / 1e6).toFixed(8));
}
