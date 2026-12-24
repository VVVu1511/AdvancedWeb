import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_LIMITS, AgentError, createAgent } from './agent.mjs';
import { createTools } from './agent-tools.mjs';
import { readEvalRequest, toEvalStop, weatherFromEval } from './eval-format.mjs';
import { MODEL_PRICES_USD_PER_MTOK } from './model-prices.mjs';
import { loadPlaceData } from './place-data.mjs';
import { createPlanValidator } from './plan-validation.mjs';
import { createProfileStore } from './profiles.mjs';

// The agent command (rubric, criterion 5; docs/agent.md; contract C5). It
// reads a data folder and a requests file in the lecturer's format
// (travel-eval/README.md) and writes, in the output folder:
//
//   plans.jsonl      one line per request: { requestId, stops, perPersonCost,
//                    toolCalls, seconds } as the eval reads it, then our own
//                    fields (status, issues, warning, candidates, counters)
//   tool-log.jsonl   one line per tool call, as the agent made it:
//                    { requestId, seq, tool, args } and the phase and time
//   model-log.jsonl  one line per model call: prompt and answer
//   summary.json     totals and the cost of one plan, with the arithmetic
//
// Weather comes from <data>/weather.json (or --weather) in the eval's format,
// never from the live forecast, so a run can be repeated offline. Each
// request sees only the days of its own forecast window, asOf to asOf + 6.
//
// There is no person at the command line, so the user's first confirmation
// keeps every proposed place. Each request runs in its own session: its
// members are labelled with the request's member ids, and their account ids
// exist only inside this process.

export { MODEL_PRICES_USD_PER_MTOK };

class RequestError extends Error {
  constructor(detail) { super(detail); this.code = 'invalid-request'; }
}

async function loadWeather(dataDir, weatherPath) {
  const path = weatherPath ?? join(dataDir, 'weather.json');
  if (!existsSync(path)) return { json: { days: {} }, source: null };
  return { json: JSON.parse(await readFile(path, 'utf8')), source: path };
}

// One request's session: members, profiles and the group, as a signed-in
// session would hold them.
function sessionFor(read, data) {
  const { id, request, party } = read;
  const userIds = party.map((_, index) => `${id}#user-${index + 1}`);
  const profiles = createProfileStore(party.map((member, index) => ({ userId: userIds[index], interests: member.interests, visitedPlaceIds: [] })), { data });
  const groupId = request.budget.kind === 'group' ? `${id}#group` : null;
  const groupMembers = (askedGroupId, userId) => (askedGroupId === groupId && userIds.includes(userId) ? [...userIds] : null);
  const labels = party.map((member) => member.label);
  const ctx = { userId: userIds[0], groupId, budget: request.budget, member: labels[0], party: party.map((member) => ({ label: member.label, interests: [...member.interests] })) };
  return { ctx, profiles, groupMembers, memberLabels: () => labels };
}

function statusOf(built) {
  if (built.warning) return 'limit-warning';
  if (!built.schedule) return 'no-schedule';
  return built.issues.length ? 'invalid' : 'ok';
}

const round6 = (value) => Number(value.toFixed(6));
const seconds = (ms) => Math.round(ms) / 1000;

// createValidator({ data, weather, start, request }) returns the validate_plan
// check of one request; by default it is the backend validator (contract C10).
// The held-out run is timed (p90 under 30 seconds is the top band) and one
// model call takes 11 to 16 seconds on the dev set. With the fallback on, a
// model call still running at 45 seconds is cut and code scores the places,
// so no request runs much past that, even when the model API stalls.
export const CLI_MODEL_CUTOFF_MS = 45_000;

// The free tier allows 15 requests a minute for the whole project, so a run can
// meet a full minute that it did not fill (the gate on main, 24/12/2026).
export const RERUN_WAIT_MS = 65_000;
// Whether the model was unavailable for now: no answer, a busy API or the
// limit per minute. An answer that was refused, a bad key and a daily quota are not.
const unavailable = (entries) => {
  const last = entries.at(-1);
  if (!last?.error || /per day/i.test(last.error)) return false;
  return last.errorKind === 'timeout' || /answered (429|5\d\d)|could not be reached/.test(last.error);
};

// reruns: how many times in all a request that code scored, because the model
// was unavailable, is planned again after a wait. 0 in the held-out run, which
// is timed. The gate uses it: it still needs every plan scored by the model.
// paceMs: a rest between two requests, outside the time of either. The PA04 gate
// calls the same key in the same minute, and it has no reruns: leave it room.
// The model log keeps every attempt; the plan and the tool log are the last one's.
//
// scoreFallback: when the model fails, code scores the places so the request
// still gets a plan (src/agent.mjs, codeProposal). Each plan says who scored
// it (scoredBy), and summary.json counts the plans code scored, so CI can
// refuse a run where the model did not do its part.
export async function runPlanFile({ dataDir, requestsPath, outDir, weatherPath, model, createValidator = createPlanValidator, now = () => Date.now(), scoreFallback = true, modelCutoffMs = CLI_MODEL_CUTOFF_MS, reruns = 0, paceMs = 0, wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }), warn = () => {} }) {
  const data = await loadPlaceData(dataDir);
  const { json: weatherJson, source } = await loadWeather(dataDir, weatherPath);
  await mkdir(outDir, { recursive: true });
  const files = Object.fromEntries(['plans', 'tool-log', 'model-log'].map((name) => [name, join(outDir, `${name}.jsonl`)]));
  for (const path of Object.values(files)) await writeFile(path, '');
  const write = (name, entry) => appendFile(files[name], `${JSON.stringify(entry)}\n`);

  const texts = (await readFile(requestsPath, 'utf8')).split(/\r?\n/).filter((text) => text.trim() !== '');
  const totals = { requests: texts.length, errors: 0, ok: 0, limitWarnings: 0, inputTokens: 0, outputTokens: 0, planned: 0, scoredByCode: 0, reruns: 0 };
  let modelName = model.name ?? null;

  const planOne = async (index, text) => {
    const started = now();
    const toolEntries = [];
    const modelEntries = [];
    const plan = { requestId: `line-${index + 1}`, stops: [], perPersonCost: {}, toolCalls: 0, seconds: 0, status: 'error', scoredBy: null, model: modelName, issues: [], warning: null, candidates: [], repairRounds: 0, modelCalls: 0, limitHit: null, inputTokens: 0, outputTokens: 0 };
    try {
      const read = readEvalRequest(text, { data });
      if (read.id) plan.requestId = read.id;
      if (!read.ok) throw new RequestError(read.detail);
      const { request } = read;
      const weather = weatherFromEval(weatherJson, { asOf: request.asOf });
      const session = sessionFor(read, data);
      const validatePlan = createValidator({ data, weather, start: request.start, request });
      const tools = createTools({ data, profiles: session.profiles, groupMembers: session.groupMembers, weather, validatePlan, memberLabels: session.memberLabels });
      const agent = createAgent({
        tools,
        model,
        now,
        scoreFallback,
        modelReserveMs: Math.max(0, AGENT_LIMITS.maxMs - modelCutoffMs),
        onToolCall: ({ seq, tool, args, ...rest }) => toolEntries.push({ requestId: plan.requestId, seq, tool, args, ...rest }),
        onModelCall: (entry) => { if (entry.model) modelName = entry.model; modelEntries.push({ requestId: plan.requestId, ...entry }); }
      });

      const proposal = await agent.proposeCandidates({ ctx: session.ctx, request });
      const built = proposal.warning
        ? { schedule: null, spending: null, issues: [], run: proposal.run, warning: proposal.warning }
        : await agent.buildSchedule({ ctx: session.ctx, request, candidates: proposal.candidates, memo: proposal.memo, run: proposal.run });
      Object.assign(plan, {
        stops: built.schedule ? built.schedule.stops.map(toEvalStop) : [],
        perPersonCost: built.spending?.perPersonCost ?? {},
        status: statusOf(built),
        scoredBy: built.run.scoredBy ?? proposal.run.scoredBy ?? null,
        model: modelName,
        issues: built.issues,
        warning: built.warning,
        candidates: proposal.candidates.map(({ placeId, score, scores, reasoning, date, partOfDay }) => ({ placeId, score, scores, reasoning, date, partOfDay })),
        repairRounds: built.run.repairRounds,
        modelCalls: built.run.modelCalls,
        limitHit: built.run.limitHit,
        inputTokens: built.run.inputTokens,
        outputTokens: built.run.outputTokens
      });
    } catch (error) {
      if (!(error instanceof RequestError) && !(error instanceof AgentError)) throw error;
      plan.error = { code: error.code, detail: error.message };
      plan.modelCalls = modelEntries.length;
    }
    // The eval counts the log lines: toolCalls is exactly what was logged,
    // and seconds is the wall time of the whole request.
    plan.toolCalls = toolEntries.length;
    plan.seconds = seconds(now() - started);
    return { plan, toolEntries, modelEntries };
  };

  for (const [index, text] of texts.entries()) {
    if (index > 0 && paceMs > 0) await wait(paceMs);
    let { plan, toolEntries, modelEntries } = await planOne(index, text);
    while (plan.scoredBy === 'code' && totals.reruns < reruns && unavailable(modelEntries)) {
      totals.reruns += 1;
      warn(`${plan.requestId}: the model was unavailable, so this request is planned again in ${RERUN_WAIT_MS / 1_000} s (rerun ${totals.reruns} of at most ${reruns}). ${modelEntries.at(-1).error}`);
      await wait(RERUN_WAIT_MS);
      const again = await planOne(index, text);
      ({ plan, toolEntries } = again);
      modelEntries = [...modelEntries, ...again.modelEntries];
    }
    if (plan.scoredBy === 'code') warn(`${plan.requestId}: code scored this plan. ${modelEntries.at(-1)?.error ?? ''}`);

    for (const entry of toolEntries) await write('tool-log', entry);
    for (const entry of modelEntries) await write('model-log', entry);
    await write('plans', plan);
    if (plan.scoredBy === 'code') totals.scoredByCode += 1;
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
    scoredByCode: totals.scoredByCode,
    reruns: totals.reruns,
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
