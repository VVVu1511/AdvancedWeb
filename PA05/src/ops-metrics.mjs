import { RULES } from './plan-schema.mjs';
import { alertHistory, evaluateSlo, isFiring, planRequests, SLO } from './slo-alert.mjs';

// The dashboard's numbers and a run's trace, worked out from the event log
// alone (docs/pa5-contracts.md, E1), so every figure can be checked against
// its lines.

const hourMs = 3_600_000;
const vietnamMs = 7 * hourMs;
const round = (value, digits = 4) => (value === null ? null : Number(value.toFixed(digits)));

// Nearest rank: the smallest value that at least p of the values do not exceed.
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

// A tool call has the correct structure when the tool accepted its name and
// arguments. Being refused for another reason is not a structure error.
const wellFormed = (entry) => entry.ok || !['invalid-arguments', 'unknown-tool'].includes(entry.error?.code);

// What the backend refused at Save. The validator logs each refusal, and the
// confirmation API logs plan.save-refused, which also covers the checks before
// the validator. Both describe the same Save, so per plan the longer list is
// the true one. Edits of a saved plan go through the validator alone, so their
// refusals are added. A Save refused for another reason (someone else's plan,
// the wrong phase) broke no rule of the validator and is not counted.
const ruleNames = new Set(Object.values(RULES));
function blockedRules(entries) {
  const byPlan = new Map();
  const of = (id) => { if (!byPlan.has(id)) byPlan.set(id, { validator: [], api: [], edits: [], saved: false }); return byPlan.get(id); };
  for (const entry of entries) {
    if (entry.event === 'validator.final' && entry.stage === 'save' && !entry.ok) of(entry.id)[of(entry.id).saved ? 'edits' : 'validator'].push(entry.rules?.[0] ?? 'unknown');
    if (entry.event === 'plan.saved') of(entry.id).saved = true;
    if (entry.event === 'plan.save-refused' && ruleNames.has(entry.rule)) of(entry.id).api.push(entry.rule);
  }
  return [...byPlan.values()].flatMap(({ validator, api, edits }) => [...(api.length >= validator.length ? api : validator), ...edits]);
}

function monthStart(now) {
  const local = new Date(now + vietnamMs);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - vietnamMs;
}

function spendOf(entries) {
  const priced = entries.filter((entry) => entry.usage);
  return {
    usd: round(priced.reduce((total, entry) => total + (entry.costUsd ?? 0), 0), 6),
    calls: priced.length,
    // Calls whose model has no known price: their cost is missing above.
    unpriced: priced.filter((entry) => typeof entry.costUsd !== 'number').length,
    inputTokens: priced.reduce((total, entry) => total + (entry.usage.inputTokens ?? 0), 0),
    outputTokens: priced.reduce((total, entry) => total + (entry.usage.outputTokens ?? 0), 0)
  };
}

const isModelCall = (entry) => entry.event === 'agent.model' || entry.event === 'companion.model';

export function computeMetrics(entries, { now = Date.now(), hours = 24, slo = SLO, capUsd = null, freeTier = false } = {}) {
  const from = now - hours * hourMs;
  const inWindow = entries.filter((entry) => Date.parse(entry.time) > from && Date.parse(entry.time) <= now);
  const of = (event) => inWindow.filter((entry) => entry.event === event);
  const requests = planRequests(entries, { now }).filter((request) => Date.parse(request.time) > from);
  const returned = requests.filter((request) => request.state === 'returned');

  // Whole hours, the current one last.
  const lastHour = Math.floor(now / hourMs) * hourMs;
  const plansPerHour = Array.from({ length: hours }, (_, index) => ({ hour: new Date(lastHour - (hours - 1 - index) * hourMs).toISOString(), plans: 0 }));
  for (const request of returned) {
    const index = hours - 1 - (lastHour - Math.floor(Date.parse(request.time) / hourMs) * hourMs) / hourMs;
    if (plansPerHour[index]) plansPerHour[index].plans += 1;
  }

  const tools = of('agent.tool');
  const repairs = of('agent.repair');
  const blocked = blockedRules(inWindow);
  const byRule = {};
  for (const rule of blocked) byRule[rule] = (byRule[rule] ?? 0) + 1;
  const repairedRules = {};
  for (const rule of repairs.flatMap((entry) => entry.rules ?? [])) repairedRules[rule] = (repairedRules[rule] ?? 0) + 1;
  const calls = inWindow.filter(isModelCall);
  const times = returned.map((request) => request.elapsedMs);
  const limitHits = (limit) => requests.filter((request) => request.limitHit === limit).length;
  const month = entries.filter((entry) => isModelCall(entry) && Date.parse(entry.time) >= monthStart(now) && Date.parse(entry.time) <= now);

  return {
    from: new Date(from).toISOString(),
    to: new Date(now).toISOString(),
    hours,
    requests: { total: requests.length, returned: returned.length, failed: requests.filter((request) => request.state === 'failed').length, refused: requests.filter((request) => request.state === 'refused').length, running: requests.filter((request) => request.state === 'running').length },
    plansPerHour,
    planTimeMs: { p50: percentile(times, 0.5), p90: percentile(times, 0.9), plans: times.length },
    toolCalls: { total: tools.length, correct: tools.filter(wellFormed).length, share: tools.length ? round(tools.filter(wellFormed).length / tools.length) : null },
    repairRounds: { total: repairs.length, perPlan: requests.length ? round(repairs.length / requests.length, 2) : null, byRule: repairedRules },
    blocked: { total: blocked.length, byRule },
    limits: { toolCalls: limitHits('tool-calls'), time: limitHits('time'), repairRounds: limitHits('repair-rounds') },
    model: {
      calls: calls.length,
      errors: calls.filter((entry) => entry.error && entry.errorKind !== 'timeout').length,
      timeouts: calls.filter((entry) => entry.errorKind === 'timeout').length,
      retries: of('agent.model-retry').length,
      scoredByCode: of('agent.finished').filter((entry) => entry.phase === 'candidates' && entry.scoredBy === 'code').length
    },
    spend: { window: spendOf(calls), month: spendOf(month), capUsd, freeTier },
    serverErrors: of('server.error').length,
    slo: { ...evaluateSlo(entries, { slo, now }), firing: isFiring(entries) },
    alerts: alertHistory(entries).slice(-50).reverse()
  };
}

const PHASES = { candidates: 'Choose candidate places', schedule: 'Build the schedule' };
const pick = (entry, keys) => Object.fromEntries(keys.filter((key) => entry[key] !== undefined && entry[key] !== null).map((key) => [key, entry[key]]));

function stepOf(entry) {
  switch (entry.event) {
    case 'agent.tool': return { kind: 'tool', name: entry.tool, ok: entry.ok, structure: wellFormed(entry) ? 'correct' : 'wrong', details: pick(entry, ['seq', 'args', 'error']) };
    case 'agent.model': return { kind: 'model', name: `${entry.model ?? 'model'} (${entry.task})`, ok: !entry.error, details: pick(entry, ['model', 'usage', 'costUsd', 'error', 'errorKind']) };
    case 'agent.model-retry': return { kind: 'retry', name: 'Model API busy, trying again', ok: false, details: pick(entry, ['status', 'waitMs']) };
    case 'agent.repair': return { kind: 'repair', name: `Repair round ${entry.round}`, ok: true, details: pick(entry, ['rules', 'droppedStops']) };
    case 'validator.final': return { kind: 'validator', name: entry.stage === 'save' ? 'Final validator at Save' : 'Backend validator on the schedule', ok: entry.ok, details: pick(entry, ['rules', 'issues']) };
    default: return { kind: 'event', name: entry.event, ok: entry.level !== 'error', details: pick(entry, Object.keys(entry).filter((key) => !['time', 'level', 'service', 'event', 'id'].includes(key))) };
  }
}

// A run as phases with their steps, in the order they were logged. A step's
// line is written when the step ends, so it starts its duration earlier.
// Steps outside a phase (opening, Save, a report) stand on their own.
export function traceOf(entries) {
  const spans = [];
  let phase = null;
  for (const entry of entries) {
    const end = Date.parse(entry.time);
    if (entry.event === 'agent.started') {
      phase = { kind: 'phase', name: PHASES[entry.phase] ?? entry.phase, startMs: end, durationMs: null, ok: null, details: {}, steps: [] };
      spans.push(phase);
      continue;
    }
    if (entry.event === 'agent.finished') {
      if (!phase) { phase = { kind: 'phase', name: PHASES[entry.phase] ?? entry.phase, startMs: end - (entry.durationMs ?? 0), steps: [] }; spans.push(phase); }
      Object.assign(phase, { durationMs: entry.durationMs ?? end - phase.startMs, ok: entry.outcome === 'ok', details: pick(entry, ['outcome', 'code', 'toolCalls', 'repairRounds', 'limitHit', 'scoredBy']) });
      phase = null;
      continue;
    }
    const step = { ...stepOf(entry), startMs: end - (entry.durationMs ?? 0), durationMs: entry.durationMs ?? null };
    if (phase && entry.event.startsWith('agent.')) phase.steps.push(step);
    else spans.push({ ...step, steps: [] });
  }
  const starts = spans.flatMap((span) => [span.startMs, ...span.steps.map((step) => step.startMs)]);
  return { startedAt: starts.length ? new Date(Math.min(...starts)).toISOString() : null, spans };
}

// The latest runs, newest first, for the list on the dashboard.
export function recentRuns(entries, { limit = 25, now = Date.now() } = {}) {
  const runs = new Map();
  for (const entry of entries) {
    if (!entry.id || !(entry.event === 'run.opened' || entry.event === 'agent.started')) continue;
    if (!runs.has(entry.id)) runs.set(entry.id, { id: entry.id, time: entry.time, mode: entry.mode ?? 'agent', state: 'opened', elapsedMs: null, saved: false });
  }
  for (const request of planRequests(entries, { now })) Object.assign(runs.get(request.id) ?? {}, { state: request.state, elapsedMs: request.elapsedMs });
  // A Save the validator passed is saved; plan.saved says the same.
  const saved = (entry) => entry.event === 'plan.saved' || (entry.event === 'validator.final' && entry.stage === 'save' && entry.ok);
  for (const entry of entries) if (saved(entry) && runs.has(entry.id)) runs.get(entry.id).saved = true;
  return [...runs.values()].sort((first, second) => second.time.localeCompare(first.time)).slice(0, limit);
}
