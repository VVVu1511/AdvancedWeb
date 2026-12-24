import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { GroupStore } from '../src/groups.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { WEATHER_WAIT_MS, createIntegration } from '../src/team-integration.mjs';
import { createWeatherFeed, readWeatherFile } from '../src/weather-feed.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// The deployment's agent integration (PA3_INTEGRATION_MODULE) and its weather
// feed. A fake model and no network.

const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const teamWeather = fileURLToPath(new URL('../evals/team/weather.json', import.meta.url));
const table = (probability) => createWeatherTable([{ hour: '2026-12-20T15:00:00+07:00', rainProbability: probability }]);

test('the weather feed refreshes a stale forecast in the background and keeps the last good one', async () => {
  let clock = 0;
  const loads = [table(0.1), Promise.reject(new Error('offline')), table(0.9)];
  let calls = 0;
  const feed = createWeatherFeed({ load: async () => loads[calls++], ttlMs: 1_000, now: () => clock });
  await feed.start();
  assert.equal(feed.current().rainProbabilityAt('2026-12-20T15:00:00+07:00'), 0.1);
  clock = 2_000;
  assert.equal(feed.current().rainProbabilityAt('2026-12-20T15:00:00+07:00'), 0.1, 'answers at once with the cached forecast');
  await feed.settled();
  assert.equal(feed.current().rainProbabilityAt('2026-12-20T15:00:00+07:00'), 0.1, 'a failed refresh keeps the last forecast');
  clock = 4_000;
  feed.current();
  await feed.settled();
  assert.equal(feed.current().rainProbabilityAt('2026-12-20T15:00:00+07:00'), 0.9);
  assert.equal(calls, 3);
});

test('a weather file holds the hourly forecast and the holidays', async () => {
  const weather = await readWeatherFile(teamWeather);
  assert.equal(weather.rainProbabilityAt('2026-12-20T15:00:00+07:00') > 0.6, true);
  assert.equal(weather.rainProbabilityAt('2026-12-19T09:00:00+07:00') <= 0.6, true);
});

test('a forecast server that never answers holds up start-up for 10 seconds at most', { timeout: 5_000 }, async () => {
  assert.equal(WEATHER_WAIT_MS, 10_000);
  const started = Date.now();
  const unused = { async generate() { throw new Error('not called'); } };
  const integration = await createIntegration({ data, groups: new GroupStore(), drafts: new Map(), env: {}, model: unused, fetchWeather: () => new Promise(() => {}), weatherWaitMs: 50 });
  assert.ok(Date.now() - started < 1_000, 'the server starts with no forecast, and the rain rule reads every hour as unknown');
  assert.equal(typeof integration.handle, 'function');
});

test('the integration refuses to start without a model key, so a deployment never fails later', async () => {
  await assert.rejects(createIntegration({ data, groups: new GroupStore(), drafts: new Map(), env: {} }), /GEMINI_API_KEY/, 'Gemini is the default provider');
  await assert.rejects(createIntegration({ data, groups: new GroupStore(), drafts: new Map(), env: { ATP_PROVIDER: 'anthropic' } }), /ANTHROPIC_API_KEY/, 'the Claude provider still needs its own key');
});

test('the integration plans for a seeded account and validates Save with its weather', async () => {
  const groups = new GroupStore();
  const { id: groupId } = groups.create({ ownerId: 'demo-linh', totalCapVnd: 4_000_000, inviteToken: 'team' });
  groups.setPersonalCap(groupId, 'demo-linh', 'demo-linh', 1_000_000);
  groups.join('team', 'demo-thai');
  groups.setPersonalCap(groupId, 'demo-thai', 'demo-thai', 1_000_000);
  const drafts = new Map();
  const prompts = [];
  const model = {
    async generate({ task, prompt, input }) {
      prompts.push(prompt);
      assert.equal(task, 'score');
      return { output: { candidates: input.places.map((place) => ({ placeId: place.placeId, date: input.trip.dates[0], partOfDay: 'afternoon', scores: input.members.map(() => 7), reasoning: `${place.name} matches the interests.` })) }, usage: { inputTokens: 10, outputTokens: 5 }, model: 'fake-model' };
    }
  };
  const logged = [];
  // A fixed clock, not the real one: this test's trip and weather-table hour are
  // hardcoded at 2026-12-20, which real time eventually passes (asOf would then
  // come after the trip date and the request would be refused before it starts).
  const now = () => new Date('2026-12-15T00:00:00+07:00').getTime();
  const integration = await createIntegration({ data, groups, drafts, env: { PA3_WEATHER_FILE: teamWeather }, model, log: (entry) => logged.push(entry), now });
  const response = await integration.handle({ method: 'POST', path: '/plans', userId: 'demo-thai', body: { party: 'group', request: { dates: ['2026-12-20'], dayStart: '09:00', dayEnd: '18:00' } } });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  assert.match(prompts[0], /cafe/, 'demo-thai\'s seed interests reach the model');
  assert.ok(logged.some((entry) => entry.kind === 'tool' && entry.tool === 'get_profile'));

  const outdoor = data.eligiblePlaces().find((place) => place.indoor_outdoor === 'outdoor' && data.menuOf(place.id).length);
  const stops = [{ placeId: outdoor.id, itemIds: [data.menuOf(outdoor.id)[0].item_id], startAt: '2026-12-20T15:00:00+07:00', endAt: '2026-12-20T15:30:00+07:00' }];
  const issues = await integration.validateForSave({ plan: { stops }, data, budget: { kind: 'individual', amountVnd: 5_000_000 }, group: null, draft: null });
  assert.ok(issues.some((issue) => issue.rule === 'rain'), JSON.stringify(issues));
});

test('an empty forecast from a failed download does not replace a good one', async () => {
  let clock = 0;
  const loads = [table(0.2), createWeatherTable([])];
  let calls = 0;
  const feed = createWeatherFeed({
    load: async () => loads[calls++],
    isUsable: (weather) => weather.rainProbabilityAt('2026-12-20T15:00:00+07:00') !== null,
    ttlMs: 1_000,
    now: () => clock
  });
  await feed.start();
  clock = 2_000;
  feed.current();
  await feed.settled();
  assert.equal(calls, 2);
  assert.equal(feed.current().rainProbabilityAt('2026-12-20T15:00:00+07:00'), 0.2);
});

test('the deployment keeps the last forecast when Open-Meteo is down', async () => {
  const forecasts = [table(0.3)];
  const integration = await createIntegration({
    data, groups: new GroupStore(), drafts: new Map(), env: {}, log: () => {},
    model: { async generate() { throw new Error('unused'); } },
    fetchWeather: async () => forecasts.shift() ?? createWeatherTable([]),
    now: () => Date.parse('2026-12-20T08:00:00Z')
  });
  const outdoor = data.eligiblePlaces().find((place) => place.indoor_outdoor === 'outdoor' && data.menuOf(place.id).length);
  const stops = [{ placeId: outdoor.id, itemIds: [data.menuOf(outdoor.id)[0].item_id], startAt: '2026-12-20T15:00:00+07:00', endAt: '2026-12-20T15:30:00+07:00' }];
  const issues = await integration.validateForSave({ plan: { stops }, data, budget: { kind: 'individual', amountVnd: 5_000_000 }, group: null, draft: null });
  assert.ok(!issues.some((issue) => issue.rule === 'rain'), 'the 0.3 forecast is in use');
});

test('the integration\'s asOf comes from its own clock, never the real one, so a fake deployment clock stays believable', async () => {
  const group = new GroupStore();
  const { id: groupId } = group.create({ ownerId: 'demo-linh', totalCapVnd: 2_000_000, inviteToken: 'solo' });
  group.setPersonalCap(groupId, 'demo-linh', 'demo-linh', 2_000_000);
  // A fixed clock far in the past: a real Date.now() would make asOf today,
  // long after any 2026-12-20 trip date, and the request would be refused.
  const now = () => new Date('2020-01-01T00:00:00+07:00').getTime();
  const drafts = new Map();
  const integration = await createIntegration({
    data, groups: group, drafts, env: { PA3_WEATHER_FILE: teamWeather }, log: () => {},
    model: { async generate({ input }) { return { output: { candidates: input.places.map((place) => ({ placeId: place.placeId, date: input.trip.dates[0], partOfDay: 'afternoon', scores: input.members.map(() => 7), reasoning: `${place.name} matches.` })) }, usage: { inputTokens: 1, outputTokens: 1 }, model: 'fake-model' }; } },
    now
  });
  const response = await integration.handle({ method: 'POST', path: '/plans', userId: 'demo-linh', body: { party: 'group', request: { dates: ['2026-12-20'], dayStart: '09:00', dayEnd: '18:00' } } });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  assert.equal(drafts.get(response.body.planId).request.asOf, '2020-01-01', 'asOf came from the injected clock, not Date.now()');
});

test('a failed forecast is tried again after five minutes, not after an hour', async () => {
  let clock = 0;
  let calls = 0;
  const good = createWeatherTable([{ hour: '2026-12-25T15:00:00+07:00', rainProbability: 0.9 }]);
  const feed = createWeatherFeed({ load: async () => { calls += 1; return calls === 1 ? createWeatherTable([]) : good; }, isUsable: (table) => table.rainProbabilityAt('2026-12-25T15:00:00+07:00') !== null, now: () => clock });
  await feed.start();
  clock = 4 * 60_000;
  feed.current();
  await feed.settled();
  assert.equal(calls, 1);
  clock = 5 * 60_000;
  feed.current();
  await feed.settled();
  assert.equal(feed.current().rainProbabilityAt('2026-12-25T15:00:00+07:00'), 0.9);
  clock = 64 * 60_000;
  feed.current();
  await feed.settled();
  assert.equal(calls, 2, 'a good forecast is kept for an hour');
});
