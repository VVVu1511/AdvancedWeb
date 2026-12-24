import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAgentService } from '../src/agent-service.mjs';
import { createEventLog } from '../src/event-log.mjs';
import { createFeature as createCompanions } from '../src/features/companions.mjs';
import { createFeature as createOps } from '../src/features/ops.mjs';
import { GroupStore } from '../src/groups.mjs';
import { loadHoChiMinhWeather } from '../src/open-meteo.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createAlert } from '../src/slo-alert.mjs';
import { createWeatherTable } from '../src/weather.mjs';
import { weatherNotices } from '../src/weather-notices.mjs';

// Unhappy paths of the observability, weather and companions parts: a killed
// process, a service that is down, input nobody expects. No network.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const T0 = Date.parse('2026-12-24T07:00:00Z');

test('a line cut by a killed process costs that line only, not the next one', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atp-log-'));
  try {
    const file = join(directory, 'events.jsonl');
    await writeFile(file, '{"time":"2026-12-24T01:00:00.000Z","event":"first","id":"1"}\n{"time":"2026-12-24T01:0');
    createEventLog({ file, write: () => {} }).emit('after-restart', { id: '2' });
    assert.deepEqual(createEventLog({ file, write: () => {} }).query().map((entry) => entry.event), ['first', 'after-restart']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

function alertSite(statuses, { webhook = 'https://hooks.example/x' } = {}) {
  let clock = T0;
  const events = createEventLog({ write: () => {}, now: () => clock });
  const sent = [];
  const alert = createAlert({ events, webhook, now: () => clock, fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body).content); const status = statuses.length ? statuses.shift() : 204; if (status === null) throw new Error('down'); return { status }; } });
  const request = async (outcome) => { clock += 1_000; const id = `r${clock}`; events.emit('agent.started', { id, phase: 'candidates' }); events.emit('agent.finished', { id, phase: 'candidates', outcome, elapsedMs: 1_000, scoredBy: 'model' }); await alert.check(id); };
  return { events, sent, request };
}

test('a notification that was not delivered is sent again after the next request, once', async () => {
  const { events, sent, request } = alertSite([429, null, 204]);
  for (let index = 0; index < 7; index += 1) await request('error');
  assert.equal(sent.length, 3, 'refused, unreachable, delivered, then quiet');
  assert.ok(sent.every((text) => text.startsWith('ALERT')));
  assert.equal(events.query({ event: 'alert.fired' }).length, 1);
  assert.deepEqual(events.query({ event: 'alert.sent' }).map((entry) => entry.delivered), [false, false, true]);
});

test('without a webhook the missing delivery is logged once, not after every request', async () => {
  const { events, request } = alertSite([], { webhook: null });
  for (let index = 0; index < 6; index += 1) await request('error');
  assert.equal(events.query({ event: 'alert.sent' }).length, 1);
});

test('a rainy hour counts even when the hour beside it has no forecast', () => {
  const weather = createWeatherTable([{ hour: '2026-12-31T12:00:00+07:00', rainProbability: 0.9 }, { hour: '2026-12-31T14:00:00+07:00', rainProbability: 0.1 }]);
  assert.equal(weather.maxRainProbabilityDuring('2026-12-31T11:30:00+07:00', '2026-12-31T12:30:00+07:00'), 0.9);
  assert.equal(weather.maxRainProbabilityDuring('2026-12-31T13:30:00+07:00', '2026-12-31T14:30:00+07:00'), null, 'unknown is still never dry');
});

test('the user is told when there is no forecast to plan with, and only within the seven days', () => {
  const request = { dates: ['2026-12-26', '2027-01-05'], dayStart: '08:00', dayEnd: '20:00', asOf: '2026-12-24' };
  const notices = weatherNotices(request, createWeatherTable([]));
  assert.equal(notices.length, 1);
  assert.match(notices[0], /no rain forecast for 26 December 2026 from 08:00 to 20:00/i);
});

test('a forecast service that never answers is given up', async () => {
  // AbortSignal.timeout does not keep a process alive. The server's open port
  // does; here a timer stands in for it.
  const alive = setTimeout(() => {}, 5_000);
  try {
    const table = await loadHoChiMinhWeather({ timeoutMs: 20, fetchImpl: (url, init) => new Promise((resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(init.signal.reason)); }) });
    assert.equal(table.coversUntil, null);
    assert.equal(table.holidayName('2027-01-01'), "New Year's Day");
  } finally { clearTimeout(alive); }
});

test('the log is filtered by instant, whatever the offset, and refuses a time it cannot read', () => {
  const events = createEventLog({ write: () => {}, now: () => Date.parse('2026-12-24T06:58:00Z') });
  events.emit('run.opened', { id: 'x' });
  const ops = createOps({ events });
  const read = (since) => ops.handle({ method: 'GET', path: '/ops/events', query: { since }, userId: 'boss', role: 'admin' });
  assert.equal(read('2026-12-24T13:00:00+07:00').body.events.length, 1);
  assert.equal(read('2026-12-24T13:00:00 07:00').body.events.length, 1, 'an unescaped + arrives as a space');
  assert.equal(read('2026-12-24T14:00:00+07:00').body.events.length, 0);
  assert.equal(read('yesterday').status, 422);
});

test('companions: an admin can undo a removal, and dates that are over are refused and never shown', async () => {
  const maps = new Map();
  const store = (name) => { if (!maps.has(name)) maps.set(name, new Map()); return maps.get(name); };
  let clock = T0;
  const feature = createCompanions({ store, events: createEventLog({ write: () => {} }), model: null, profiles: createProfileStore([]), now: () => clock });
  const call = (method, path, userId, body, role = 'member') => feature.handle({ method, path, userId, role, body });
  for (const body of [undefined, null, 'x', [], { alias: 5 }, { alias: 'An', from: 5, to: 6 }, { alias: 'An', from: '2027-02-30', to: '2027-03-01' }, { alias: 'An', from: '2026-12-01', to: '2026-12-23' }]) assert.equal((await call('PUT', '/companions/me', 'a', body)).status, 422, JSON.stringify(body));
  await call('PUT', '/companions/me', 'a', { alias: 'An', from: '2026-12-24', to: '2026-12-25' });
  const [seen] = (await call('PUT', '/companions/me', 'b', { alias: 'Binh', from: '2026-12-25', to: '2026-12-26' })).body.companions;
  assert.deepEqual(seen.sharedDates, { from: '2026-12-25', to: '2026-12-25' });
  clock += 3 * 86_400_000;
  const [later] = (await call('GET', '/companions', 'b')).body.companions;
  assert.deepEqual([later.from, later.sharedDates], [null, null]);
  clock = T0;

  await call('POST', `/companions/${seen.id}/report`, 'b', { reason: 'other' });
  const [report] = (await call('GET', '/companions/reports', 'boss', undefined, 'admin')).body.reports;
  const decide = (action) => call('PATCH', `/companions/reports/${report.id}`, 'boss', { action }, 'admin');
  await decide('suspend');
  assert.equal((await call('PUT', '/companions/me', 'a', { alias: 'An' })).status, 403);
  assert.equal((await decide('dismiss')).body.status, 'dismissed');
  assert.equal((await call('PUT', '/companions/me', 'a', { alias: 'An' })).status, 200);
});

async function planned({ generate, request, now, budgetVnd = 3_000_000, keep = 12 }) {
  const drafts = new Map();
  const service = createAgentService({ data, groups: new GroupStore(), drafts, model: { name: 'fake', generate }, scoreFallback: true, profiles: createProfileStore([]), weather: () => createWeatherTable([]), newId: () => 'p', now, today: () => '2026-12-24' });
  const made = await service.handle({ method: 'POST', path: '/plans', userId: 'u', body: { party: 'solo', budgetVnd, request } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const draft = drafts.get('p');
  return { draft, built: await service.buildSchedule({ planId: 'p', ownerId: 'u', candidates: draft.candidates.slice(0, keep) }) };
}
const dead = async () => { throw new Error('404'); };

test('a day the agent could not fill is named before Save refuses it', async () => {
  // Three days, and only one place kept that is not open on all of them.
  const request = { dates: ['2027-01-03', '2027-01-04', '2027-01-05'], dayStart: '09:00', dayEnd: '13:00' };
  let found = null;
  for (let keep = 1; keep <= 3 && !found; keep += 1) {
    const { built } = await planned({ generate: async ({ input }) => ({ output: { candidates: input.places.filter((place) => Object.keys(place.openings).length).sort((first, second) => Object.keys(first.openings).length - Object.keys(second.openings).length).slice(0, 12).map((place) => ({ placeId: place.placeId, date: Object.keys(place.openings)[0], partOfDay: 'morning', scores: input.members.map(() => 7), reasoning: 'ok' })) }, usage: null, model: 'fake' }), request, keep });
    const days = new Set(built.schedule.stops.map((stop) => stop.startAt.slice(0, 10)));
    if (days.size < 3) found = { built, missing: request.dates.filter((date) => !days.has(date)) };
  }
  assert.ok(found, 'the scenario leaves a day empty');
  for (const date of found.missing) assert.ok(found.built.notices.some((notice) => notice.includes(`could not fit a stop on ${Number(date.slice(8))} January 2027`)), JSON.stringify(found.built.notices));
});

test('a trip that starts today, after its first hour, says so', async () => {
  const request = { dates: ['2026-12-24'], dayStart: '09:00', dayEnd: '20:00' };
  const { draft } = await planned({ generate: dead, request, now: () => Date.parse('2026-12-24T15:30:00+07:00') });
  assert.ok(draft.notices.some((notice) => /already 15:30/.test(notice)), JSON.stringify(draft.notices));
  const early = await planned({ generate: dead, request, now: () => Date.parse('2026-12-24T08:00:00+07:00') });
  assert.ok(!early.draft.notices.some((notice) => /already/.test(notice)));
});
