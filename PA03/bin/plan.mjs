#!/usr/bin/env node
// The agent command (docs/agent.md):
//
//   node bin/plan.mjs --data <data folder> --requests <requests.jsonl> --out <output folder> [--weather <file>] [--model <id>]
//
// It calls the real model, so it needs ANTHROPIC_API_KEY in the environment
// of this process (or an `ant auth login` profile). It is never run by the
// unit tests.
import { parseArgs } from 'node:util';
import { createClaudeModel } from '../src/claude-model.mjs';
import { runPlanFile } from '../src/plan-cli.mjs';

const { values } = parseArgs({
  options: {
    data: { type: 'string' },
    requests: { type: 'string' },
    out: { type: 'string' },
    weather: { type: 'string' },
    model: { type: 'string' }
  }
});

if (!values.data || !values.requests || !values.out) {
  console.error('Usage: node bin/plan.mjs --data <folder> --requests <file.jsonl> --out <folder> [--weather <file>] [--model <id>]');
  process.exit(2);
}

// validate_plan runs the backend validator, the same one Save uses
// (docs/contracts.md, C10). It is owned by the validator workstream.
const validator = await import('../src/plan-validator.mjs');
if (typeof validator.createPlanValidator !== 'function') {
  console.error('src/plan-validator.mjs does not export createPlanValidator({ data, weather }) yet (docs/contracts.md, C10). The command cannot validate plans without it.');
  process.exit(2);
}

const model = createClaudeModel({ model: values.model ?? process.env.ATP_MODEL ?? undefined });
const summary = await runPlanFile({
  dataDir: values.data,
  requestsPath: values.requests,
  outDir: values.out,
  weatherPath: values.weather,
  model,
  createValidator: validator.createPlanValidator
});
console.log(JSON.stringify(summary, null, 2));
