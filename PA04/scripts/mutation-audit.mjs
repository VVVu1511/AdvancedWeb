#!/usr/bin/env node
// Mutation audit (PA#4, criterion 3): for each guardrail, delete or break the
// check in the code, run the tests that are meant to guard it, and say
// whether they went red. A test that stays green with its check deleted
// tests the fake, not the check. The code is restored after every mutation,
// even if the run is interrupted; `git diff` is empty when the audit ends.
//
//   node scripts/mutation-audit.mjs [--only <id-prefix>] [--out evidence/mutation-audit.txt]
//
// Exit 0 when every mutation turned a test red or is listed as expected to
// survive; exit 1 when a mutation that must be caught was not.

import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));

const agentTests = ['test/agent.test.mjs'];
const toolTests = ['test/agent-tools.test.mjs'];
const gate = ['test/human-gate.test.mjs'];
const gemini = ['test/gemini-model.test.mjs'];

// `survives: true` marks a mutation we know is also guarded by a second layer,
// so a green test file is expected (the report says so).
export const MUTATIONS = [
  { id: 'limits-tool-calls', group: 'limits', rule: 'a thirteenth tool call is never made', file: 'src/agent.mjs', find: "if (run.toolCalls >= limits.maxToolCalls) throw new LimitReached('tool-calls');", replace: '', tests: agentTests, survives: 'the planner counts its calls ahead (agent.mjs, FINAL_CALLS) and stops by itself, so this line is only the backstop' },
  { id: 'limits-repair-rounds', group: 'limits', rule: 'a third repair round is never run', file: 'src/agent.mjs', find: "if (s.run.repairRounds >= limits.maxRepairRounds) throw new LimitReached('repair-rounds');", replace: '', tests: agentTests },
  { id: 'limits-time', group: 'limits', rule: 'a run past 90 seconds stops', file: 'src/agent.mjs', find: "const ensureTime = () => { if (elapsed() >= limits.maxMs) throw new LimitReached('time'); };", replace: 'const ensureTime = () => {};', tests: agentTests },

  { id: 'schema-unknown-place', group: 'schema', rule: 'a place the model invents is refused', file: 'src/agent.mjs', find: 'const place = byId.get(entry?.placeId);', replace: 'const place = byId.get(entry?.placeId) ?? { placeId: entry?.placeId, openings: { [entry?.date]: true } };', tests: agentTests },
  { id: 'schema-date', group: 'schema', rule: 'a date outside the trip is refused', file: 'src/agent.mjs', find: 'if (!dates.includes(entry.date)) errors.push(', replace: 'if (false) errors.push(', tests: agentTests, survives: 'the next check refuses a date the place has no opening on, and openings exist only for trip dates' },
  { id: 'schema-score-range', group: 'schema', rule: 'a score above 10 is refused', file: 'src/agent.mjs', find: 'score >= 0 && score <= 10', replace: 'score >= 0', tests: agentTests },
  { id: 'schema-extra-keys', group: 'schema', rule: 'a total or a cost the model adds is refused', file: 'src/agent.mjs', find: 'if (extra.length) errors.push(', replace: 'if (false) errors.push(', tests: agentTests },
  { id: 'schema-save-body', group: 'schema', rule: 'an unknown field in a schedule is a schema error', file: 'src/plan-schema.mjs', find: 'for (const key of Object.keys(plan)) if (!planKeys.has(key)) add(', replace: 'for (const key of Object.keys(plan)) if (false) add(', tests: ['test/plan-schema.test.mjs', ...gate] },

  { id: 'tools-unknown-tool', group: 'tools', rule: 'an unknown tool (read_database) is refused', file: 'src/agent-tools.mjs', find: "if (!Object.hasOwn(handlers, name)) throw new ToolError('unknown-tool',", replace: "if (false) throw new ToolError('unknown-tool',", tests: toolTests },
  { id: 'tools-unknown-argument', group: 'tools', rule: 'a missing, extra or user argument is refused', file: 'src/agent-tools.mjs', find: 'if (!allowed.includes(key)) throw invalid(', replace: 'if (false) throw invalid(', tests: toolTests },
  { id: 'tools-profile-party', group: 'tools', rule: 'get_profile for a user outside the party is forbidden (I4)', file: 'src/agent-tools.mjs', find: '!Array.isArray(userIds) || !userIds.includes(ctx.userId)', replace: '!Array.isArray(userIds)', tests: toolTests },
  { id: 'tools-money-from-session', group: 'tools', rule: 'compute_cost accepts no budget from the request; the session holds it', file: 'src/agent-tools.mjs', find: "requireArgs(args, ['stops'], ['stops']);", replace: "requireArgs(args, ['stops', 'budget'], ['stops']);", tests: toolTests },

  { id: 'input-vocabulary', group: 'model input', rule: 'interests reach the model only as vocabulary tags (I3)', file: 'src/agent-prompts.mjs', find: '(list ?? []).filter((interest) => vocabulary.has(interest))', replace: '(list ?? [])', tests: ['test/model-input.test.mjs'] },
  { id: 'input-structured-fields', group: 'model input', rule: 'a place reaches the model as structured fields only (I1, I5)', file: 'src/agent-prompts.mjs', find: '      openings: place.openings\n', replace: '      openings: place.openings,\n      description: place.description\n', tests: ['test/model-input.test.mjs'] },
  { id: 'input-unknown-interest', group: 'model input', rule: 'the API refuses an interest outside the vocabulary (422)', file: 'src/agent-service.mjs', find: 'if (unknownInterests.length) return problem(', replace: 'if (false) return problem(', tests: ['test/model-input.test.mjs', 'test/agent-service.test.mjs'] },

  { id: 'gemini-key-header', group: 'gemini adapter', rule: 'the key travels in a header, not in the URL or body', file: 'src/gemini-model.mjs', find: "'x-goog-api-key': key", replace: "'x-goog-key-in-body': key", tests: gemini },
  { id: 'gemini-key-in-errors', group: 'gemini adapter', rule: 'an error message never carries the key', file: 'src/gemini-model.mjs', find: "String(text).split(key).join('[key]')", replace: 'String(text)', tests: gemini },
  { id: 'gemini-retry-client-errors', group: 'gemini adapter', rule: 'a wrong request or bad key is not retried', file: 'src/gemini-model.mjs', find: 'new Set([429, 500, 502, 503, 504])', replace: 'new Set([400, 401, 403, 404, 429, 500, 502, 503, 504])', tests: gemini },
  { id: 'gemini-refusal', group: 'gemini adapter', rule: 'a refused answer is an error, not a plan', file: 'src/gemini-model.mjs', find: 'if (REFUSAL_REASONS.has(candidate.finishReason)) throw', replace: 'if (false) throw', tests: gemini },
  { id: 'gemini-cut-off', group: 'gemini adapter', rule: 'a cut-off answer is an error, not a partial plan', file: 'src/gemini-model.mjs', find: "if (candidate.finishReason === 'MAX_TOKENS') throw", replace: 'if (false) throw', tests: gemini },
  { id: 'gemini-thought-parts', group: 'gemini adapter', rule: 'thinking parts are not part of the answer', file: 'src/gemini-model.mjs', find: '!part.thought && ', replace: '', tests: gemini },
  { id: 'gemini-abort', group: 'gemini adapter', rule: 'the agent time limit stops the retry wait', file: 'src/gemini-model.mjs', find: "if (signal?.aborted) throw signal.reason ?? new Error('aborted');\n      }", replace: '}', tests: gemini },

  { id: 'gate-save-phase', group: 'human gate', rule: 'Save is refused before the place list is confirmed', file: 'src/confirmation-api.mjs', find: "if (draft.phase !== 'schedule-review') return problem(409, 'schedule-review-unavailable', 'Confirm candidate places before saving the schedule.');", replace: '', tests: gate },
  { id: 'gate-save-shape', group: 'human gate', rule: 'Save refuses a schedule of the wrong shape', file: 'src/confirmation-api.mjs', find: 'const saveIssue = reviewIssue(body, draft.selection);\n        if (saveIssue) return validationProblem(saveIssue);', replace: '', tests: gate },
  { id: 'gate-save-validator', group: 'human gate', rule: 'Save runs the backend validator', file: 'src/confirmation-api.mjs', find: 'if (issues.length) return validationProblem(issues[0]);\n\n        draft.schedule', replace: 'draft.schedule', tests: gate },
  { id: 'gate-save-validates-body', group: 'human gate', rule: 'Save validates the body it receives, not the stored draft', file: 'src/confirmation-api.mjs', find: 'await validateForSave({ plan: body,', replace: 'await validateForSave({ plan: draft.schedule,', tests: gate },
  { id: 'gate-edit-owner', group: 'human gate', rule: 'only the owner edits a draft', file: 'src/confirmation-api.mjs', find: "const draft = ownedDraft(drafts, scheduleRoute[1], userId);", replace: 'const draft = drafts.get(scheduleRoute[1]);', tests: gate },
  { id: 'gate-save-owner', group: 'human gate', rule: 'only the owner saves a draft', file: 'src/confirmation-api.mjs', find: 'const draft = ownedDraft(drafts, saveRoute[1], userId);', replace: 'const draft = drafts.get(saveRoute[1]);', tests: gate },
  { id: 'gate-save-existing-owner', group: 'human gate', rule: 'a member cannot save over the owner\'s shared plan', file: 'src/confirmation-api.mjs', find: "if (existing.ownerId !== userId) return problem(404, 'plan-not-found', 'No owned draft exists.');", replace: '', tests: gate },
  { id: 'gate-read-draft', group: 'human gate', rule: 'no other member reads a draft before Save', file: 'src/confirmation-api.mjs', find: 'const draft = ownedDraft(drafts, planRoute[1], userId);', replace: 'const draft = drafts.get(planRoute[1]);', tests: gate },
  { id: 'gate-read-candidates', group: 'human gate', rule: 'no other member reads the candidates before Save', file: 'src/confirmation-api.mjs', find: 'const draft = ownedDraft(drafts, candidatesRoute[1], userId);', replace: 'const draft = drafts.get(candidatesRoute[1]);', tests: gate },
  { id: 'gate-confirm-owner', group: 'human gate', rule: 'only the owner confirms the place list', file: 'src/confirmation-api.mjs', find: 'const draft = ownedDraft(drafts, confirmationRoute[1], userId);', replace: 'const draft = drafts.get(confirmationRoute[1]);', tests: gate },
  { id: 'gate-limit-warning', group: 'human gate', rule: 'a draft that hit a limit cannot be saved', file: 'src/confirmation-api.mjs', find: "if (warning) return problem(409, 'limit-warning-draft', warning, { rule: RULES.LIMIT_WARNING });", replace: '', tests: gate },
  { id: 'gate-spending-layer-1', group: 'human gate', rule: 'Save checks spending in the API (the validator checks it again)', file: 'src/confirmation-api.mjs', find: 'if (spending.issues.length) return validationProblem(spending.issues[0]);', replace: '', tests: gate, survives: 'the backend validator runs the same cap rule, so two layers guard it' }
];

export const applyMutation = (source, mutation) => source.replace(mutation.find, () => mutation.replace);

function runTests(tests) {
  const started = Date.now();
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...tests], { cwd: root, encoding: 'utf8', timeout: 240_000 });
  const failed = [...result.stdout.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((match) => match[1].replace(/\s+#.*$/, ''));
  const fails = Number(/^# fail (\d+)/m.exec(result.stdout)?.[1] ?? Number.NaN);
  const passes = Number(/^# pass (\d+)/m.exec(result.stdout)?.[1] ?? Number.NaN);
  // A run that fails without a single failing test is a crash (a syntax error
  // the mutation made), not a test catching the mutation.
  const crashed = result.status !== 0 && !(fails > 0);
  return { red: result.status !== 0 && fails > 0, crashed, fails, passes, failed, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

export async function audit({ only = '', log = () => {} } = {}) {
  const results = [];
  for (const mutation of MUTATIONS.filter((candidate) => candidate.id.startsWith(only))) {
    const path = `${root}${mutation.file}`;
    const original = await readFile(path, 'utf8');
    const restore = () => writeFile(path, original);
    const onSignal = () => { writeFile(path, original).then(() => process.exit(130)); };
    process.once('SIGINT', onSignal);
    try {
      const mutated = applyMutation(original, mutation);
      if (mutated === original) throw new Error(`${mutation.id}: the text to change was not found in ${mutation.file}`);
      await writeFile(path, mutated);
      const before = runTests(mutation.tests); // red here means the mutation is caught
      results.push({ id: mutation.id, group: mutation.group, rule: mutation.rule, file: mutation.file, tests: mutation.tests, ...before, survives: mutation.survives ?? null });
      log(results.at(-1));
    } finally {
      process.removeListener('SIGINT', onSignal);
      await restore();
    }
    const after = runTests(mutation.tests);
    results.at(-1).greenWhenRestored = !after.red;
  }
  return results;
}

export function formatAudit(results) {
  const lines = ['| # | Group | Guardrail | Check removed (file) | Tests run | Result with the check removed | Green again when restored |', '|---|---|---|---|---|---|---|'];
  results.forEach((result, index) => {
    const outcome = result.crashed ? '**CRASH: the mutated code did not run; fix the mutation**' : result.red ? `**RED** (${result.fails} failing: ${result.failed.slice(0, 2).join('; ').slice(0, 110)}${result.failed.length > 2 ? '; …' : ''}; ${result.passes} pass)` : result.survives ? `green, expected: ${result.survives}` : '**GREEN: the test does not catch it**';
    lines.push(`| ${index + 1} | ${result.group} | ${result.rule} | \`${result.id}\` (\`${result.file}\`) | ${result.tests.join(', ')} | ${outcome} | ${result.greenWhenRestored ? 'yes' : '**no**'} |`);
  });
  const caught = results.filter((result) => result.red).length;
  const missed = results.filter((result) => !result.red && !result.survives).length;
  lines.push('', `${results.length} mutations: ${caught} caught (a test went red), ${results.filter((result) => !result.red && result.survives).length} expected to survive, ${missed} not caught.`);
  return lines.join('\n');
}

async function main() {
  const { values } = parseArgs({ options: { only: { type: 'string', default: '' }, out: { type: 'string' } } });
  const results = await audit({ only: values.only, log: (result) => console.error(`${result.crashed ? 'CRASH' : result.red ? 'RED  ' : 'green'} ${result.id} (${result.seconds}s)`) });
  const text = formatAudit(results);
  console.log(text);
  if (values.out) {
    await mkdir(dirname(values.out), { recursive: true });
    await writeFile(values.out, `${text}\n\nRun on ${new Date().toISOString()}\n`);
  }
  return results.some((result) => !result.red && !result.survives) || results.some((result) => !result.greenWhenRestored) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }, (error) => { console.error(error.message); process.exitCode = 2; });
}
