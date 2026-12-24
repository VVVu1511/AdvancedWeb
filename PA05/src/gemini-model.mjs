import { proxiedFetch, proxyFrom } from './claude-model.mjs';

// The Gemini model behind the agent: the same interface as src/claude-model.mjs
//
//   model.generate({ task, system, prompt, schema, signal })
//     → { output, usage: { inputTokens, outputTokens }, model }
//
// It calls the Gemini API over HTTPS from the backend only. The key is read
// from GEMINI_API_KEY (or GOOGLE_API_KEY) when the first call is made, travels
// in the x-goog-api-key header, and is never put in a URL, a log, an error
// message or a browser file. responseJsonSchema makes the answer JSON that
// matches the task's schema; agent.mjs still checks every value before it is
// used. The agent's time limit aborts the request through signal. Behind the
// held-out run's proxy the request goes through HTTPS_PROXY, as for Claude.
// GEMINI_BASE_URL replaces the host (tests, or a team's own endpoint).

export const GEMINI_HOST = 'generativelanguage.googleapis.com';
// Google no longer serves gemini-2.5-flash to new keys: our production key got
// a 404 on 24/12/2026, which names this model instead.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const MAX_OUTPUT_TOKENS = 16_000;
// A busy API (503, 500, 502, 504, 429) or a dropped connection is tried again
// after a wait that doubles, or the longer one the API names: the free tier
// allows 15 requests a minute, and its 429 says in the body when to come back.
// A wait that would not leave time for a call within budgetMs, and a daily quota, are given up at
// once, so code can score the places instead of a person waiting for nothing.
// The agent's time limit still ends everything through the signal. A wrong
// request or a bad key (400, 401, 403, 404) is not retried.
export const GEMINI_RETRY = Object.freeze({ retries: 3, delayMs: 2_000, maxDelayMs: 60_000 });
const TRANSIENT = new Set([429, 500, 502, 503, 504]);
const sleepFor = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason ?? new Error('aborted')); return; }
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason ?? new Error('aborted')); }, { once: true });
});

const REFUSAL_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY']);

function keyFrom(env) {
  for (const name of ['GEMINI_API_KEY', 'GOOGLE_API_KEY']) if (typeof env[name] === 'string' && env[name].trim() !== '') return env[name].trim();
  return null;
}

// The seconds a refusal asks to wait: Retry-After, or Google's RetryInfo, or
// the sentence in the message, whichever is longest. NaN when it names none.
function namedWait(response, error) {
  const info = (error?.details ?? []).map((detail) => /^([\d.]+)s$/.exec(detail?.retryDelay ?? '')?.[1]);
  const said = /retry in ([\d.]+)s/i.exec(error?.message ?? '')?.[1];
  const waits = [response.headers?.get?.('retry-after'), ...info, said].map(Number).filter((seconds) => seconds > 0);
  return waits.length ? Math.max(...waits) * 1_000 : Number.NaN;
}
// What a call needs after the wait: 2 to 7 seconds in the runs of 24/12/2026.
const CALL_MS = 5_000;
const isDailyQuota = (error) => (error?.details ?? []).some((detail) => (detail?.violations ?? []).some((violation) => /PerDay/i.test(violation?.quotaId ?? '')));
const errorOf = (raw) => { try { return JSON.parse(raw)?.error ?? null; } catch { return null; } };

const withoutKey = (text, key) => (key ? String(text).split(key).join('[key]') : String(text));

export function createGeminiModel({ fetch: injected, model = DEFAULT_GEMINI_MODEL, env = process.env, retry = GEMINI_RETRY, sleep = sleepFor } = {}) {
  let fetchPromise = injected ? Promise.resolve(injected) : null;

  return Object.freeze({
    name: model,
    async generate({ system, prompt, schema, signal, budgetMs = Infinity, onRetry = () => {} }) {
      const began = performance.now();
      const key = keyFrom(env);
      if (!key) throw new Error('GEMINI_API_KEY is not set.');
      fetchPromise ??= Promise.resolve(proxyFrom(env) ? proxiedFetch(env) : globalThis.fetch);
      const send = await fetchPromise;
      const base = (env.GEMINI_BASE_URL?.trim() || `https://${GEMINI_HOST}`).replace(/\/+$/, '');
      const url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const init = {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, maxOutputTokens: MAX_OUTPUT_TOKENS }
        }),
        signal
      };
      let response;
      let raw;
      for (let attempt = 0; ; attempt += 1) {
        let failure = null;
        try {
          response = await send(url, init);
          raw = await response.text();
          if (response.ok || !TRANSIENT.has(response.status)) break;
        } catch (error) {
          if (signal?.aborted) throw error;
          failure = error;
        }
        const refusal = failure ? null : errorOf(raw);
        const named = failure ? Number.NaN : namedWait(response, refusal);
        const backoff = retry.delayMs * 2 ** attempt;
        // A second more than named, so the limit has surely moved on.
        const wait = Math.min(Number.isNaN(named) ? backoff : Math.max(backoff, named + 1_000), retry.maxDelayMs);
        const inTime = performance.now() - began + wait + CALL_MS < budgetMs;
        if (attempt >= retry.retries || !inTime || isDailyQuota(refusal)) {
          if (failure) throw new Error(withoutKey(`The Gemini API could not be reached: ${failure.message}`, key));
          break;
        }
        // A retry that works still shows in the trace: the API was busy.
        onRetry({ status: failure ? null : response.status, waitMs: wait });
        await sleep(wait, signal);
        if (signal?.aborted) throw signal.reason ?? new Error('aborted');
      }
      let reply = null;
      try { reply = JSON.parse(raw); } catch { /* not JSON */ }
      if (!response.ok) {
        const detail = reply?.error ? `${reply.error.status ? `${reply.error.status}: ` : ''}${reply.error.message ?? ''}` : 'no error body';
        throw new Error(withoutKey(`The Gemini API answered ${response.status}. ${detail}`.trim(), key).slice(0, 500));
      }
      if (!reply) throw new Error('The Gemini API answer is not valid JSON.');
      if (reply.promptFeedback?.blockReason) throw new Error(`The model refused the request (${reply.promptFeedback.blockReason}).`);
      const candidate = reply.candidates?.[0];
      if (!candidate) throw new Error('The model gave no answer.');
      if (REFUSAL_REASONS.has(candidate.finishReason)) throw new Error(`The model refused the request (${candidate.finishReason}).`);
      if (candidate.finishReason === 'MAX_TOKENS') throw new Error('The model answer was cut off at the output token limit.');
      const text = (candidate.content?.parts ?? []).filter((part) => !part.thought && typeof part.text === 'string').map((part) => part.text).join('');
      if (text.trim() === '') throw new Error('The model returned no text.');
      let output;
      try {
        output = JSON.parse(text);
      } catch {
        throw new Error('The model answer is not valid JSON.');
      }
      const usage = reply.usageMetadata ?? {};
      return {
        output,
        usage: { inputTokens: usage.promptTokenCount ?? 0, outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0) },
        model: reply.modelVersion ?? model
      };
    }
  });
}
