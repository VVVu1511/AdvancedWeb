import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { scoreInput, scorePrompt } from '../src/agent-prompts.mjs';
import { createAgentService } from '../src/agent-service.mjs';
import { GroupStore } from '../src/groups.mjs';
import { loadHoChiMinhWeather, VIETNAM_HOLIDAYS, weatherTableFromOpenMeteo } from '../src/open-meteo.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createIntegration } from '../src/team-integration.mjs';
import { createWeatherTable } from '../src/weather.mjs';
import { HOLIDAY_BUFFER_MIN, weatherNotices } from '../src/weather-notices.mjs';

// Weather and public holidays as input to the agent (scope 5).

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const model = { async generate({ input }) { return { output: { candidates: input.places.map((place, index) => ({ placeId: place.placeId, date: input.trip.dates[0], partOfDay: ['morning', 'afternoon', 'evening'][index % 3], scores: input.members.map(() => 7), reasoning: 'It fits.' })) }, usage: { inputTokens: 1, outputTokens: 1 }, model: 'fake' }; } };

// The clock is fixed: the suite must pass on any day it runs, or a red CI on
// main keeps the site from being deployed.
const NOW = () => Date.parse('2026-12-30T09:00:00+07:00');
async function planWith(weather, date) {
  const drafts = new Map();
  const service = createAgentService({ data, groups: new GroupStore(), drafts, model, profiles: createProfileStore([]), weather: () => weather, newId: () => 'plan-1', now: NOW, today: () => '2026-12-30' });
  const response = await service.handle({ method: 'POST', path: '/plans', userId: 'u1', body: { party: 'solo', budgetVnd: 3_000_000, request: { dates: [date], dayStart: '08:00', dayEnd: '21:00' } } });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const draft = drafts.get('plan-1');
  const built = await service.buildSchedule({ planId: 'plan-1', ownerId: 'u1', candidates: draft.candidates });
  return { draft, built };
}
const gaps = (stops) => stops.slice(1).map((stop, index) => (Date.parse(stop.startAt) - Date.parse(stops[index].endAt)) / 60_000 - data.travelMinutes(stops[index].placeId, stop.placeId));

test('1 January 2027 is a holiday, also when the forecast cannot be reached', async () => {
  assert.ok(VIETNAM_HOLIDAYS.some((holiday) => holiday.date === '2027-01-01'));
  const offline = await loadHoChiMinhWeather({ fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(offline.holidayName('2027-01-01'), "New Year's Day");
});

test('an hour Open-Meteo sends as null stays unknown, never 0%', () => {
  const table = weatherTableFromOpenMeteo({ hourly: { time: ['2026-12-31T09:00', '2026-12-31T10:00'], precipitation_probability: [null, 20] } });
  assert.equal(table.rainProbabilityAt('2026-12-31T09:00:00+07:00'), null);
  assert.equal(table.rainProbabilityAt('2026-12-31T10:00:00+07:00'), 0.2);
});

test('on a public holiday every ride has the extra minutes, and the group is told why', async () => {
  const weather = createWeatherTable([], { holidays: VIETNAM_HOLIDAYS });
  const { draft, built } = await planWith(weather, '2027-01-01');
  assert.ok(built.schedule.stops.length >= 2);
  assert.ok(gaps(built.schedule.stops).every((spare) => spare >= HOLIDAY_BUFFER_MIN), JSON.stringify(gaps(built.schedule.stops)));
  assert.match(draft.notices[0], /1 January 2027 is a public holiday/);
  assert.deepEqual(built.notices, draft.notices);
  const usual = await planWith(weather, '2027-01-02');
  assert.ok(gaps(usual.built.schedule.stops).some((spare) => spare < HOLIDAY_BUFFER_MIN), 'an ordinary day keeps the plain ride times');
  assert.ok(!usual.draft.notices.some((notice) => /holiday/.test(notice)), JSON.stringify(usual.draft.notices));
});

test('the model reads the holiday; a trip without one sends exactly what it sent before', () => {
  const request = { dates: ['2027-01-01'], dayStart: '08:00', dayEnd: '21:00', interests: [] };
  const input = scoreInput({ request, members: [], places: [], holidays: [{ date: '2027-01-01', name: "New Year's Day" }] });
  assert.match(scorePrompt(input).prompt, /public holiday/);
  const plain = scoreInput({ request, members: [], places: [] });
  assert.equal(Object.hasOwn(plain.trip, 'publicHolidays'), false);
  assert.doesNotMatch(scorePrompt(plain).prompt, /holiday/);
});

test('the sample rainy afternoon keeps outdoor stops away and always says that it is a sample', async () => {
  const hours = Array.from({ length: 24 }, (_, hour) => `2026-12-31T${String(hour).padStart(2, '0')}:00`);
  const fetchImpl = async () => ({ ok: true, json: async () => ({ hourly: { time: hours, precipitation_probability: hours.map(() => 5) } }) });
  const weather = await loadHoChiMinhWeather({ fetchImpl, sampleRainDate: '2026-12-31' });
  assert.equal(weather.rainProbabilityAt('2026-12-31T11:00:00+07:00'), 0.05);
  assert.equal(weather.rainProbabilityAt('2026-12-31T15:00:00+07:00'), 0.9);
  const { draft, built } = await planWith(weather, '2026-12-31');
  assert.match(draft.notices[0], /from 12:00 to 19:00 \(a sample forecast, not a real one\)/);
  for (const stop of built.schedule.stops) {
    if (data.place(stop.placeId).indoor_outdoor !== 'outdoor') continue;
    const [from, to] = [Date.parse(stop.startAt), Date.parse(stop.endAt)];
    assert.ok(to <= Date.parse('2026-12-31T12:00:00+07:00') || from >= Date.parse('2026-12-31T19:00:00+07:00'), JSON.stringify(stop));
  }
});

test('a notice never promises a forecast beyond the seven days the agent plans with', () => {
  const weather = createWeatherTable([{ hour: '2027-01-09T09:00:00+07:00', rainProbability: 0.9 }]);
  assert.deepEqual(weatherNotices({ dates: ['2027-01-09'], dayStart: '08:00', dayEnd: '21:00', asOf: '2026-12-30' }, weather), []);
  assert.equal(weatherNotices({ dates: ['2027-01-09'], dayStart: '08:00', dayEnd: '21:00', asOf: '2027-01-08' }, weather).filter((notice) => /^Rain is likely/.test(notice)).length, 1);
});

test('a fixed forecast file that is over gives way to the live forecast', async () => {
  let loads = 0;
  const start = (now) => createIntegration({ data, groups: new GroupStore(), drafts: new Map(), model, log: () => {}, now: () => Date.parse(now), env: { PA3_WEATHER_FILE: fileURLToPath(new URL('../shared-data/weather.json', import.meta.url)) }, fetchWeather: async () => { loads += 1; return createWeatherTable([]); } });
  await start('2026-12-22T12:00:00+07:00');
  assert.equal(loads, 0, 'the file still covers this day');
  await start('2026-12-23T12:00:00+07:00');
  assert.equal(loads, 1);
  await assert.rejects(createIntegration({ data, groups: new GroupStore(), drafts: new Map(), model, env: { ATP_SAMPLE_RAIN_DATE: '31/12' } }), /ATP_SAMPLE_RAIN_DATE/);
});

test('three days from a start place with no call to spare: the holiday minutes leave no day empty', async () => {
  // Found by random trips: the stay still fitted after the allowance for a
  // long ride, but not after the ride and the holiday minutes.
  const framed = ['p010', 'p004', 'p008', 'p001', 'p012', 'p013', 'p006', 'p007', 'p003', 'p002', 'p005', 'p011'];
  const parts = { p006: 'evening', p005: 'evening', p003: 'afternoon' };
  const scores = [8, 7, 7, 6, 5, 5, 4, 3, 2, 0, 0, 0];
  const frame = { async generate({ input }) { return { output: { candidates: framed.map((placeId, index) => ({ placeId, date: '2027-01-01', partOfDay: parts[placeId] ?? 'morning', scores: input.members.map(() => scores[index]), reasoning: 'It fits.' })) }, usage: { inputTokens: 1, outputTokens: 1 }, model: 'fake' }; } };
  const dates = ['2027-01-01', '2027-01-02', '2027-01-03'];
  const weather = createWeatherTable([], { holidays: dates.map((date) => ({ date, name: 'A holiday' })) });
  const drafts = new Map();
  const service = createAgentService({ data, groups: new GroupStore(), drafts, model: frame, profiles: createProfileStore([]), weather: () => weather, newId: () => 'plan-1', now: NOW, today: () => '2026-12-30' });
  const response = await service.handle({ method: 'POST', path: '/plans', userId: 'u1', body: { party: 'solo', budgetVnd: 300_000, request: { dates, dayStart: '16:00', dayEnd: '23:00', start: { placeId: 'p009' } } } });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const built = await service.buildSchedule({ planId: 'plan-1', ownerId: 'u1', candidates: drafts.get('plan-1').candidates });
  assert.deepEqual([...new Set(built.schedule.stops.map((stop) => stop.startAt.slice(0, 10)))], dates);
});
