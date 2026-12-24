import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENT_LIMITS, createAgent } from '../src/agent.mjs';
import { CODE_SCORED_NOTICE } from '../src/agent-service.mjs';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { createGeminiModel } from '../src/gemini-model.mjs';
import { GroupStore } from '../src/groups.mjs';
import { costUsd } from '../src/model-prices.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createIntegration } from '../src/team-integration.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// Every step of a run in the event log (criterion 3). A fake model, no network.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const answer = ({ input }) => ({ output: { candidates: input.places.map((place) => ({ placeId: place.placeId, date: input.trip.dates[0], partOfDay: 'afternoon', scores: input.members.map(() => 7), reasoning: 'It fits.' })) }, usage: { inputTokens: 4_000, outputTokens: 1_000 }, model: 'gemini-3.5-flash-lite' });

async function deployment({ generate = async (call) => answer(call), env = {}, places = data } = {}) {
  const events = createEventLog({ write: () => {} });
  const groups = new GroupStore();
  const drafts = new Map();
  const sharedPlans = new Map();
  const integration = await createIntegration({ data: places, groups, drafts, events, profiles: createProfileStore([]), model: { name: 'gemini-2.5-flash', generate }, env, fetchWeather: async () => createWeatherTable([]) });
  const confirmation = createConfirmationApi({ groups, drafts, sharedPlans, data, buildSchedule: integration.buildSchedule, validateForSave: integration.validateForSave });
  const plan = () => integration.handle({ method: 'POST', path: '/plans', userId: 'demo-linh', body: { party: 'solo', budgetVnd: 3_000_000, request: { dates: ['2030-01-07'], dayStart: '09:00', dayEnd: '20:00' } } });
  const confirm = (id) => confirmation.handle({ method: 'POST', path: `/plans/${id}/candidates/confirm`, userId: 'demo-linh', body: { pinnedPlaceIds: [], removedPlaceIds: [] } });
  const save = (id, schedule) => confirmation.handle({ method: 'POST', path: `/plans/${id}/save`, userId: 'demo-linh', body: schedule });
  return { events, drafts, sharedPlans, groups, integration, plan, confirm, save };
}

test('one id finds the whole run: tools, model with cost, validator, phases, and no person', async () => {
  const { events, plan, confirm, save } = await deployment();
  const { body: { planId } } = await plan();
  const { body: { schedule } } = await confirm(planId);
  assert.equal((await save(planId, schedule)).status, 201);
  const lines = events.query({ id: planId });
  const names = lines.map((entry) => entry.event);
  assert.deepEqual([names[0], names.at(-1)], ['agent.started', 'validator.final']);
  const tools = lines.filter((entry) => entry.event === 'agent.tool');
  assert.deepEqual(tools.slice(-2).map((entry) => entry.tool), ['compute_cost', 'validate_plan']);
  assert.ok(tools.every((entry) => entry.ok && typeof entry.durationMs === 'number' && entry.durationMs >= 0));
  const model = lines.find((entry) => entry.event === 'agent.model');
  assert.equal(model.costUsd, 0.0037, '4,000 x $0.30/M + 1,000 x $2.50/M');
  assert.deepEqual(lines.filter((entry) => entry.event === 'validator.final').map(({ stage, ok }) => [stage, ok]), [['schedule', true], ['save', true]]);
  assert.deepEqual(lines.filter((entry) => entry.event === 'agent.finished').map(({ phase, outcome, scoredBy }) => [phase, outcome, scoredBy]), [['candidates', 'ok', 'model'], ['schedule', 'ok', 'model']]);
  assert.doesNotMatch(JSON.stringify(lines), /demo-linh|@|You help a group/, 'no account id, email or prompt');
});

test('a model that fails does not lose the plan: code scores it, the group is told, and the log shows both', async () => {
  const { events, drafts, plan } = await deployment({ generate: async () => { throw new Error('The Gemini API answered 503.'); } });
  const response = await plan();
  assert.equal(response.status, 201);
  assert.equal(drafts.get(response.body.planId).notices[0], CODE_SCORED_NOTICE);
  const lines = events.query({ id: response.body.planId });
  assert.equal(lines.find((entry) => entry.event === 'agent.model').errorKind, 'api');
  assert.equal(lines.find((entry) => entry.event === 'agent.finished').scoredBy, 'code');
});

test('a model call that the time limit ends is in the log as a timeout', async () => {
  const calls = [];
  const agent = createAgent({ limits: { ...AGENT_LIMITS, maxMs: 30 }, model: { generate: () => new Promise(() => {}) }, onModelCall: (entry) => calls.push(entry), tools: { call: (name) => ({ ok: true, result: name === 'get_profile' ? { member: 'me', interests: [], visitedPlaceIds: [] } : { places: data.eligiblePlaces().slice(0, 9).map((place) => ({ placeId: place.id, name: place.name, category: place.category, district: place.district, setting: 'indoor', priceLevel: 1, typicalDurationMin: 60, interests: [], openings: [{ from: '09:00', to: '20:00' }] })) } }) } });
  const proposal = await agent.proposeCandidates({ ctx: { userId: 'u1', groupId: null, budget: { kind: 'individual', amountVnd: 1 } }, request: { dates: ['2030-01-07'], dayStart: '09:00', dayEnd: '20:00' } });
  assert.equal(proposal.warning.limit, 'time');
  assert.deepEqual(calls.map((entry) => entry.errorKind), ['timeout']);
});

test('a busy Gemini API shows as a retry, also when the retry works', async () => {
  const replies = [{ status: 503, text: '{}' }, { status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }] } }], modelVersion: 'gemini-3.5-flash-lite' }) }];
  const retries = [];
  const model = createGeminiModel({ env: { GEMINI_API_KEY: 'k' }, sleep: async () => {}, fetch: async () => { const reply = replies.shift(); return { ok: reply.status === 200, status: reply.status, text: async () => reply.text }; } });
  await model.generate({ system: 's', prompt: 'p', schema: {}, onRetry: (entry) => retries.push(entry) });
  assert.deepEqual(retries, [{ status: 503, waitMs: 2_000 }]);
});

test('a cost is measured or unknown, never a made-up zero', () => {
  assert.equal(costUsd('some-new-model', { inputTokens: 5, outputTokens: 5 }), null);
  assert.equal(costUsd('gemini-3.5-flash-lite', null), null);
});

test('a trip with too few open places is a refusal the user can fix, not a returned plan', async () => {
  // Only five places are open to choose from.
  const { events, integration } = await deployment({ places: { ...data, eligiblePlaces: () => data.eligiblePlaces().slice(0, 5) } });
  const response = await integration.handle({ method: 'POST', path: '/plans', userId: 'demo-linh', body: { party: 'solo', budgetVnd: 3_000_000, request: { dates: ['2030-01-07'], dayStart: '09:00', dayEnd: '20:00' } } });
  assert.equal(response.status, 422);
  const finished = events.query({ event: 'agent.finished' });
  assert.deepEqual(finished.map(({ outcome }) => outcome), ['refused']);
});
