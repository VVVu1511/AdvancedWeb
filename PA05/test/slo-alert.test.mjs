import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createConfirmationApi } from '../src/confirmation-api.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { GroupStore } from '../src/groups.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createAlert, evaluateSlo, readSlo, SLO } from '../src/slo-alert.mjs';
import { createIntegration } from '../src/team-integration.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// The service level objective and its alert (criterion 3). No network.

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

test('the objective: a slow, failed or lost request is a miss, a refusal is neither, and few requests are not judged', () => {
  const events = made([...run('ok', 0, 59), ...run('slow', 100, 61), ...run('refused', 200, 5, 'refused'), [300, 'agent.started', { id: 'lost', phase: 'candidates' }]]);
  assert.deepEqual((({ runs, good, met }) => ({ runs, good, met }))(evaluateSlo(events.query(), { now: T0 + 310_000 })), { runs: 2, good: 1, met: null }, 'the last one may still be running');
  assert.deepEqual((({ runs, good, met }) => ({ runs, good, met }))(evaluateSlo(events.query(), { now: T0 + 600_000 })), { runs: 3, good: 1, met: false });
  assert.equal(evaluateSlo(events.query(), { now: T0 + 25 * 3_600_000 }).runs, 0, 'the window is 24 hours');
});

test('a plan scored by code is a miss, so a model that is down sets off the alert', async () => {
  const { events, plan, confirm } = await deployment({ generate: async () => { throw new Error('The Gemini API answered 404.'); } });
  for (let index = 0; index < 3; index += 1) {
    const made = await plan();
    assert.equal(made.status, 201, 'the user still gets a plan');
    assert.equal((await confirm(made.body.planId)).status, 200);
  }
  assert.deepEqual((({ runs, good, met }) => ({ runs, good, met }))(evaluateSlo(events.query())), { runs: 3, good: 0, met: false });
  assert.equal(events.query({ event: 'alert.fired' }).length, 1);
});

test('the alert fires once, tells the webhook, survives a restart and resolves', async () => {
  let clock = T0;
  const events = createEventLog({ write: () => {}, now: () => clock });
  const sent = [];
  const make = () => createAlert({ events, webhook: 'https://hooks.example/secret-token', fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body).content); return { status: 204 }; }, now: () => clock });
  const add = (id, outcome) => { clock += 1_000; events.emit('agent.started', { id, phase: 'candidates' }); clock += 1_000; events.emit('agent.finished', { id, phase: 'candidates', outcome, elapsedMs: 1_000 }); };
  add('a', 'ok'); add('b', 'ok');
  await make().check('b');
  assert.equal(sent.length, 0, 'two requests are not judged');
  add('c', 'error');
  await make().check('c');
  await make().check('c');
  assert.equal(sent.length, 1, 'one notification, also from a restarted server');
  assert.match(sent[0], /^ALERT .*66\.7% of the last 3 plan requests returned a plan scored by the model within 60 s/);
  for (let index = 0; index < 7; index += 1) add(`good-${index}`, 'ok');
  await make().check('good-6');
  assert.match(sent[1], /^RESOLVED/);
  assert.deepEqual(events.query().filter((entry) => entry.event.startsWith('alert.')).map((entry) => entry.event), ['alert.fired', 'alert.sent', 'alert.resolved', 'alert.sent']);
  assert.doesNotMatch(JSON.stringify(events.query()), /secret-token/);
});

test('a webhook that is down is logged and does not break the plan', async () => {
  const { events, plan } = await deployment({ env: { ATP_SLO_SECONDS: '0.000001', ATP_ALERT_WEBHOOK: 'https://hooks.example/secret-token' }, generate: async (call) => { await new Promise((resolve) => { setTimeout(resolve, 5); }); return answer(call); }, fetchAlert: async () => { throw new Error('connect https://hooks.example/secret-token'); } });
  for (let index = 0; index < 3; index += 1) assert.equal((await plan()).status, 201);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  assert.equal(events.query({ event: 'alert.fired' }).length, 1, 'the rehearsal limit makes real requests miss');
  assert.equal(events.query({ event: 'alert.sent' })[0].delivered, false);
  assert.doesNotMatch(JSON.stringify(events.query()), /secret-token/);
  assert.equal(readSlo({}), SLO);
  assert.throws(() => readSlo({ ATP_SLO_SECONDS: '0' }), /ATP_SLO_SECONDS/);
});

test('a check reads only the lines it judges, so a long log does not slow a plan down', async () => {
  const events = made([...run('a', 0, 1), ...run('b', 10, 1), ...run('c', 20, 1, 'error')]);
  const asked = [];
  const watched = { emit: events.emit, query: (filter) => { asked.push(filter?.event); return events.query(filter); } };
  await createAlert({ events: watched, now: () => T0 + 60_000 }).check('c');
  assert.ok(asked.length && asked.every(Boolean), 'never the whole log');
  assert.equal(events.query({ event: 'alert.fired' }).length, 1);
});
