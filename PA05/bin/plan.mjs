#!/usr/bin/env node
// The agent command (docs/agent.md):
//
//   node bin/plan.mjs --data <data folder> --requests <requests.jsonl> --out <output folder> [--weather <file>] [--model <id>] [--no-fallback] [--reruns <n>] [--pace <seconds>]
//
// When the model fails, code scores the places so every request still gets a
// plan; the plan says scoredBy "code" and summary.json counts them.
// --no-fallback turns that off: a failed model call leaves the request with
// an error and no stops.
// --reruns <n> plans a request again, a minute later, when the model was
// unavailable: at most n times in the whole run (default 0).
// --pace <seconds> rests between two requests (default 0).
//
// The requests, the weather, plans.jsonl and tool-log.jsonl are in the
// lecturer's formats (travel-eval/README.md), so the output goes straight to
// travel-eval/eval.mjs: `npm run plan:dev`, then `npm run eval:dev`.
//
// It calls the real model, so it needs GEMINI_API_KEY (or ANTHROPIC_API_KEY
// with ATP_PROVIDER=anthropic) in the environment of this process. It is never run by the
// unit tests.
import { parseArgs } from 'node:util';
import { createModel } from '../src/model-factory.mjs';
import { runPlanFile } from '../src/plan-cli.mjs';

// validate_plan runs the backend validator that Save uses
// (src/plan-validator.mjs, docs/contracts.md C10).

const { values } = parseArgs({
  options: {
    data: { type: 'string' },
    requests: { type: 'string' },
    out: { type: 'string' },
    weather: { type: 'string' },
    model: { type: 'string' },
    reruns: { type: 'string', default: '0' },
    pace: { type: 'string', default: '0' },
    'no-fallback': { type: 'boolean', default: false }
  }
});

if (!values.data || !values.requests || !values.out || ![values.reruns, values.pace].every((value) => /^\d{1,2}$/.test(value))) {
  console.error('Usage: node bin/plan.mjs --data <folder> --requests <file.jsonl> --out <folder> [--weather <file>] [--model <id>] [--no-fallback] [--reruns <n>] [--pace <seconds>]');
  process.exit(2);
}

const model = createModel({ model: values.model });
const summary = await runPlanFile({
  dataDir: values.data,
  requestsPath: values.requests,
  outDir: values.out,
  weatherPath: values.weather,
  model,
  scoreFallback: !values['no-fallback'],
  reruns: Number(values.reruns),
  paceMs: Number(values.pace) * 1_000,
  warn: (line) => console.error(line)
});
console.log(JSON.stringify(summary, null, 2));
