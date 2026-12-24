import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { createFeature as createOps } from '../src/features/ops.mjs';
import { GroupStore } from '../src/groups.mjs';
import { costUsd } from '../src/model-prices.mjs';
import { computeMetrics, percentile, recentRuns, traceOf } from '../src/ops-metrics.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createIntegration } from '../src/team-integration.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// A trace and the dashboard numbers, worked out from the event log (criterion 3).

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const answer = ({ input }) => ({ output: { candidates: input.places.map((place) => ({ placeId: place.placeId, date: input.trip.dates[0], partOfDay: 'afternoon', scores: input.members.map(() => 7), reasoning: 'It fits.' })) }, usage: { inputTokens: 4_000, outputTokens: 1_000 }, model: 'gemini-3.5-flash-lite' });

async function deployment({ generate = async (call) => answer(call), env = {}, fetchAlert } = {}) {
  const events = createEventLog({ write: () => {} });
  const groups = new GroupStore();
  const drafts = new Map();
  const sharedPlans = new Map();
  const integration = await createIntegration({ data, groups, drafts, events, profiles: createProfileStore([]), model: { name: 'gemini-2.5-flash', generate }, env, fetchWeather: async () => createWeatherTable([]), fetchAlert });
  const confirmation = createConfirmationApi({ groups, drafts, sharedPlans, data, buildSchedule: integration.buildSchedule, validateForSave: integration.validateForSave });
  const plan = () => integration.handle({ method: 'POST', path: '/plans', userId: 'demo-linh', body: { party: 'solo', budgetVnd: 3_000_000, request: { dates: ['2030-01-07'], dayStart: '09:00', dayEnd: '20:00' } } });
  const confirm = (id) => confirmation.handle({ method: 'POST', path: `/plans/${id}/candidates/confirm`, userId: 'demo-linh', body: { pinnedPlaceIds: [], removedPlaceIds: [] } });
  const save = (id, schedule) => confirmation.handle({ method: 'POST', path: `/plans/${id}/save`, userId: 'demo-linh', body: schedule });
  return { events, drafts, sharedPlans, groups, plan, confirm, save };
}

const T0 = Date.parse('2026-12-25T03:00:00Z');
function made(list) {
  let clock = T0;
  const events = createEventLog({ write: () => {}, now: () => clock });
  for (const [seconds, event, fields] of list) { clock = T0 + seconds * 1_000; events.emit(event, fields); }
  return events;
}
const run = (id, start, seconds, outcome = 'ok', extra = {}) => [[start, 'agent.started', { id, phase: 'candidates' }], [start + seconds, 'agent.finished', { id, phase: 'candidates', outcome, elapsedMs: seconds * 1_000, ...extra }]];

test('blocked violations: only rules of the validator count, and a refused edit of a saved plan adds to them', () => {
  const at = (minute, event, fields) => ({ time: new Date(Date.UTC(2026, 11, 25, 3, minute)).toISOString(), level: 'info', service: 'atp-web', event, ...fields });
  const entries = [
    at(1, 'plan.save-refused', { id: 'a', status: 404, rule: 'authorization' }),
    at(2, 'plan.save-refused', { id: 'a', status: 409, rule: 'phase' }),
    at(3, 'plan.save-refused', { id: 'a', status: 422, rule: 'spending' }),
    at(4, 'validator.final', { id: 'a', stage: 'save', ok: true, rules: [] }),
    at(4, 'plan.saved', { id: 'a' }),
    at(5, 'validator.final', { id: 'a', stage: 'save', ok: false, rules: ['rain'] })
  ];
  assert.deepEqual(computeMetrics(entries, { now: Date.UTC(2026, 11, 25, 4) }).blocked, { total: 2, byRule: { spending: 1, rain: 1 } });
});

test('a run becomes phases with their steps', async () => {
  const { events, plan, confirm, save } = await deployment();
  const { body: { planId } } = await plan();
  const { body: { schedule } } = await confirm(planId);
  assert.equal((await save(planId, schedule)).status, 201);
  const lines = events.query({ id: planId });
  const { spans } = traceOf(lines);
  assert.deepEqual(spans.map((span) => span.kind), ['phase', 'phase', 'validator', 'validator']);
  assert.equal(spans[0].steps.filter((step) => step.kind === 'tool').length, 2);
  assert.equal(spans[0].steps.find((step) => step.kind === 'model').details.usage.inputTokens, 4_000);
});

test('a plan that code scored counts as a model error and as a returned plan', async () => {
  const { events, plan } = await deployment({ generate: async () => { throw new Error('The Gemini API answered 503.'); } });
  await plan();
  const metrics = computeMetrics(events.query());
  assert.deepEqual([metrics.model.errors, metrics.model.scoredByCode, metrics.requests.returned], [1, 1, 1]);
});

test('the dashboard numbers follow from the lines', () => {
  const events = made([
    ...run('a', 0, 10), ...run('b', 100, 20), ...run('c', 200, 90, 'limit', { limitHit: 'time' }),
    [300, 'agent.tool', { id: 'a', tool: 'get_menu', ok: true }], [300, 'agent.tool', { id: 'a', tool: 'get_menu', ok: false, error: { code: 'invalid-arguments' } }],
    [300, 'agent.repair', { id: 'a', round: 1, rules: ['rain'] }],
    // One Save, refused once and logged by both the validator and the API; and
    // one refused by the API before the validator ran.
    [310, 'validator.final', { id: 'a', stage: 'save', ok: false, rules: ['rain'] }], [310, 'plan.save-refused', { id: 'a', rule: 'rain' }], [320, 'plan.save-refused', { id: 'a', rule: 'spending' }],
    [330, 'validator.final', { id: 'b', stage: 'save', ok: false, rules: ['travel-gap'] }],
    [340, 'agent.model', { id: 'a', usage: { inputTokens: 1, outputTokens: 1 }, costUsd: 0.5 }], [341, 'agent.model', { id: 'a', usage: { inputTokens: 1, outputTokens: 1 }, costUsd: null }], [342, 'agent.model', { id: 'a', error: 'x', errorKind: 'timeout' }]
  ]);
  const metrics = computeMetrics(events.query(), { now: T0 + 600_000, capUsd: 5 });
  assert.deepEqual([metrics.requests.returned, metrics.requests.failed, metrics.plansPerHour.at(-1).plans, metrics.plansPerHour.length], [2, 1, 2, 24]);
  assert.deepEqual([metrics.planTimeMs.p50, metrics.planTimeMs.p90], [10_000, 20_000]);
  assert.equal(metrics.toolCalls.share, 0.5);
  assert.deepEqual(metrics.blocked, { total: 3, byRule: { rain: 1, spending: 1, 'travel-gap': 1 } });
  assert.equal(metrics.limits.time, 1);
  assert.deepEqual([metrics.model.errors, metrics.model.timeouts], [0, 1]);
  assert.deepEqual([metrics.spend.month.usd, metrics.spend.month.unpriced], [0.5, 1]);
  assert.equal(percentile([], 0.5), null);
  assert.deepEqual(recentRuns(events.query(), { now: T0 + 600_000 }).map((entry) => [entry.id, entry.state]), [['c', 'failed'], ['b', 'returned'], ['a', 'returned']]);
});

test('/ops: an admin reads everything; a member opens only a run of a plan they may see', async () => {
  const site = await deployment();
  const { body: { planId } } = await site.plan();
  const ops = createOps(site);
  const get = (path, userId, role = 'member', query) => ops.handle({ method: 'GET', path, userId, role, query });
  assert.equal(get('/ops/metrics', 'demo-linh').status, 403);
  assert.equal(get('/ops/metrics', 'boss', 'admin').body.requests.returned, 1);
  assert.equal(get('/ops/metrics', 'boss', 'admin', { hours: '9' }).status, 422);
  assert.equal(get('/ops/runs', 'boss', 'admin').body.runs[0].id, planId);
  assert.equal(get(`/ops/runs/${planId}`, 'demo-linh').status, 200);
  assert.equal(get(`/ops/runs/${planId}`, 'demo-thai').status, 404);
  assert.equal(get(`/ops/runs/${planId}`, null, null).status, 401);
  assert.equal(ops.handle({ method: 'POST', path: '/ops/runs', userId: 'boss', role: 'admin' }), null, 'read-only');
});
