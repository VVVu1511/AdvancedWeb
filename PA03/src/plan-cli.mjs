import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AgentError, createAgent } from './agent.mjs';
import { createTools } from './agent-tools.mjs';
import { loadPlaceData } from './place-data.mjs';
import { createPlanValidator } from './plan-validation.mjs';
import { createProfileStore } from './profiles.mjs';
import { validateTripRequest } from './trip-request.mjs';
import { createWeatherTable } from './weather.mjs';

// The agent command (rubric, criterion 5; docs/agent.md). It reads a data
// folder and a requests file and writes, in the output folder:
//
//   plans.jsonl      one line per request: candidates, schedule, spending,
//                    issues, warning, and the run counters
//   tool-log.jsonl   one line per tool call, as the agent made it
//   model-log.jsonl  one line per model call: prompt and answer
//   summary.json     totals and the cost of one plan, with the arithmetic
//
// Weather comes from <data>/weather.json (or --weather), never from the live
// forecast, so a run can be repeated offline. A request line is
//
//   { "id", "request": <trip request, contract C8>, "members": [{ "interests", "visitedPlaceIds" }],
//     "confirm"?: { "pinnedPlaceIds", "removedPlaceIds" } }
//
// There is no person at the command line, so "confirm" stands for the user's
// first confirmation; without it every proposed place is kept. The lecturer's
// format will be adapted here when travel-eval is published (contract C5).

export const MODEL_PRICES_USD_PER_MTOK = Object.freeze({
  'claude-opus-5-5': Object.freeze({ input: 4, output: 20 }),
  'claude-sonnet-5-5': Object.freeze({ input: 2, output: 10 }),
  'claude-haiku-5-5': Object.freeze({ input: 0.1, output: 0.5 })
});

const lineKeys = new Set(['id', 'request', 'members', 'confirm']);

class RequestError extends Error {
  constructor(detail) { super(detail); this.code = 'invalid-request'; }
}

async function loadWeather(dataDir, weatherPath) {
  const path = weatherPath ?? join(dataDir, 'weather.json');
  if (!existsSync(path)) return { weather: createWeatherTable([]), source: null };
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  return { weather: createWeatherTable(parsed.hourly ?? [], { holidays: parsed.holidays ?? [] }), source: path };
}

function parseLine(text, index) {
  let line;
  try { line = JSON.parse(text); } catch { throw new RequestError(`Line ${index + 1} is not JSON.`); }
  if (!line || typeof line !== 'object' || Array.isArray(line)) throw new RequestError(`Line ${index + 1} must be an object.`);
  const id = typeof line.id === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(line.id) ? line.id : `line-${index + 1}`;
  return { id, line };
}

function prepareRequest({ id, line }, data) {
  for (const key of Object.keys(line)) if (!lineKeys.has(key)) throw new RequestError(`Unknown field ${key}.`);
  const checked = validateTripRequest(line.request, { data });
  if (!checked.ok) throw new RequestError(checked.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '));
  const { request } = line;
  const members = Array.isArray(line.members) ? line.members : [];
  const partySize = request.budget.kind === 'group' ? request.budget.memberCapsVnd.length : 1;
  if (members.length !== partySize) throw new RequestError(`The request has ${members.length} members but the budget is for ${partySize}.`);
  // Ids exist only inside this process, as a session would hold them.
  const userIds = members.map((_, index) => `${id}-member-${index + 1}`);
  let profiles;
  try {
    profiles = createProfileStore(members.map((member, index) => ({ userId: userIds[index], interests: member?.interests, visitedPlaceIds: member?.visitedPlaceIds })), { data });
  } catch (error) {
    throw new RequestError(error.message);
  }
  const groupId = request.budget.kind === 'group' ? `${id}-group` : null;
  const ctx = { userId: userIds[0], groupId, budget: request.budget };
  const groupMembers = (askedGroupId, userId) => (askedGroupId === groupId && userIds.includes(userId) ? [...userIds] : null);
  const confirm = line.confirm ?? {};
  return { request, ctx, profiles, groupMembers, confirm };
}

function statusOf(built) {
  if (built.warning) return 'limit-warning';
  if (!built.schedule) return 'no-schedule';
  return built.issues.length ? 'invalid' : 'ok';
}

const round6 = (value) => Number(value.toFixed(6));

// createValidator({ data, weather, start }) returns the validate_plan check of
// one request; by default it is the backend validator (contract C10).
export async function runPlanFile({ dataDir, requestsPath, outDir, weatherPath, model, createValidator = createPlanValidator, now }) {
  const data = await loadPlaceData(dataDir);
  const { weather, source } = await loadWeather(dataDir, weatherPath);
  await mkdir(outDir, { recursive: true });
  const files = Object.fromEntries(['plans', 'tool-log', 'model-log'].map((name) => [name, join(outDir, `${name}.jsonl`)]));
  for (const path of Object.values(files)) await writeFile(path, '');
  const write = (name, entry) => appendFile(files[name], `${JSON.stringify(entry)}\n`);

  const texts = (await readFile(requestsPath, 'utf8')).split(/\r?\n/).filter((text) => text.trim() !== '');
  const totals = { requests: texts.length, errors: 0, ok: 0, limitWarnings: 0, inputTokens: 0, outputTokens: 0, planned: 0 };
  let modelName = model.name ?? null;

  for (const [index, text] of texts.entries()) {
    let id = `line-${index + 1}`;
    const toolEntries = [];
    const modelEntries = [];
    const plan = { requestId: id, status: 'error', model: modelName, candidates: [], confirmed: null, schedule: null, spending: null, issues: [], warning: null, toolCalls: 0, repairRounds: 0, modelCalls: 0, seconds: 0, limitHit: null, inputTokens: 0, outputTokens: 0 };
    try {
      const parsed = parseLine(text, index);
      id = parsed.id;
      plan.requestId = id;
      const { request, ctx, profiles, groupMembers, confirm } = prepareRequest(parsed, data);
      const validatePlan = createValidator({ data, weather, start: request.start ?? null });
      const tools = createTools({ data, profiles, groupMembers, weather, validatePlan });
      const agent = createAgent({
        tools,
        model,
        now,
        onToolCall: (entry) => toolEntries.push({ requestId: id, ...entry }),
        onModelCall: (entry) => { if (entry.model) modelName = entry.model; modelEntries.push({ requestId: id, ...entry }); }
      });

      const proposal = await agent.proposeCandidates({ ctx, request });
      const proposed = new Set(proposal.candidates.map((candidate) => candidate.placeId));
      const confirmed = {
        pinnedPlaceIds: (confirm.pinnedPlaceIds ?? []).filter((placeId) => proposed.has(placeId)),
        removedPlaceIds: (confirm.removedPlaceIds ?? []).filter((placeId) => proposed.has(placeId))
      };
      const built = await agent.buildSchedule({ ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run, ...confirmed });
      Object.assign(plan, {
        status: statusOf(built),
        model: modelName,
        candidates: proposal.candidates.map(({ placeId, score, scores, reasoning, date, partOfDay }) => ({ placeId, score, scores, reasoning, date, partOfDay })),
        confirmed,
        schedule: built.schedule,
        spending: built.spending && { perPersonVnd: built.spending.perPersonVnd, partySize: built.spending.partySize, groupTotalVnd: built.spending.groupTotalVnd, perStop: built.spending.perStop },
        issues: built.issues,
        warning: built.warning,
        toolCalls: built.run.toolCalls,
        repairRounds: built.run.repairRounds,
        modelCalls: built.run.modelCalls,
        seconds: built.run.elapsedMs / 1000,
        limitHit: built.run.limitHit,
        inputTokens: built.run.inputTokens,
        outputTokens: built.run.outputTokens
      });
    } catch (error) {
      if (!(error instanceof RequestError) && !(error instanceof AgentError)) throw error;
      plan.error = { code: error.code, detail: error.message };
      plan.toolCalls = toolEntries.length;
      plan.modelCalls = modelEntries.length;
      plan.seconds = toolEntries.length ? Math.max(...toolEntries.map((entry) => entry.elapsedMs)) / 1000 : 0;
    }

    for (const entry of toolEntries) await write('tool-log', entry);
    for (const entry of modelEntries) await write('model-log', entry);
    await write('plans', plan);
    if (plan.status === 'error') totals.errors += 1;
    else {
      totals.planned += 1;
      totals.inputTokens += plan.inputTokens;
      totals.outputTokens += plan.outputTokens;
      if (plan.status === 'ok') totals.ok += 1;
      if (plan.status === 'limit-warning') totals.limitWarnings += 1;
    }
  }

  const price = MODEL_PRICES_USD_PER_MTOK[modelName] ?? null;
  const cost = price ? (totals.inputTokens * price.input + totals.outputTokens * price.output) / 1e6 : null;
  const summary = {
    model: modelName,
    dataDir,
    weatherSource: source,
    requests: totals.requests,
    planned: totals.planned,
    ok: totals.ok,
    limitWarnings: totals.limitWarnings,
    errors: totals.errors,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    costUsd: cost === null ? null : round6(cost),
    costPerPlanUsd: cost === null || totals.planned === 0 ? null : round6(cost / totals.planned),
    costArithmetic: price
      ? `${totals.inputTokens} input tokens × $${price.input}/M + ${totals.outputTokens} output tokens × $${price.output}/M = $${round6(cost)}; divided by ${totals.planned} plans = $${totals.planned ? round6(cost / totals.planned) : 0} per plan`
      : 'No price is known for this model.'
  };
  await writeFile(join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}
