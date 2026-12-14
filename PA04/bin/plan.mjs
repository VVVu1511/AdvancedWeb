#!/usr/bin/env node
// The agent command (docs/agent.md):
//
//   node bin/plan.mjs --data <data folder> --requests <requests.jsonl> --out <output folder> [--weather <file>] [--model <id>] [--no-fallback]
//
// When the model fails, code scores the places so every request still gets a
// plan; the plan says scoredBy "code" and summary.json counts them.
// --no-fallback turns that off: a failed model call leaves the request with
// an error and no stops.
//
// The requests, the weather, plans.jsonl and tool-log.jsonl are in the
// lecturer's formats (travel-eval/README.md), so the output goes straight to
// travel-eval/eval.mjs: `npm run plan:dev`, then `npm run eval:dev`.
//
// It calls the real model, so it needs ANTHROPIC_API_KEY in the environment
// of this process (or an `ant auth login` profile). It is never run by the
// unit tests.
import { parseArgs } from 'node:util';
import { createClaudeModel } from '../src/claude-model.mjs';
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
    'no-fallback': { type: 'boolean', default: false }
  }
});

if (!values.data || !values.requests || !values.out) {
  console.error('Usage: node bin/plan.mjs --data <folder> --requests <file.jsonl> --out <folder> [--weather <file>] [--model <id>]');
  process.exit(2);
}

const model = createClaudeModel({ model: values.model || process.env.ATP_MODEL || undefined });
const summary = await runPlanFile({
  dataDir: values.data,
  requestsPath: values.requests,
  outDir: values.out,
  weatherPath: values.weather,
  model,
  scoreFallback: !values['no-fallback']
});
console.log(JSON.stringify(summary, null, 2));
