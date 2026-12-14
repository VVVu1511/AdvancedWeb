import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { runPlanFile } from '../src/plan-cli.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// search_places keeps only the places the session can afford at all: a place
// whose cheapest item is already over the budget (the amount, the lowest cap
// or the group total) is never offered. Money is worked out by the same code
// as compute_cost. Without this, a tight budget gets 20 places it cannot pay
// for, the model frames them, and the request ends with no stop at all.

const sharedDir = fileURLToPath(new URL('../shared-data/', import.meta.url));
const published = await loadPlaceData(sharedDir);
const profiles = createProfileStore([{ userId: 'u1', interests: ['entertainment', 'music'], visitedPlaceIds: [] }]);
const tools = createTools({ data: published, profiles, groupMembers: () => null, weather: createWeatherTable([]), validatePlan: () => [] });
const session = (budget) => ({ userId: 'u1', groupId: null, budget, trip: { dayStart: '17:00', dayEnd: '23:30' } });
const cheapest = (placeId) => Math.min(...published.menuOf(placeId).map((item) => item.price_vnd));

test('with no money at all, search_places offers only places with a free item', () => {
  const found = tools.call('search_places', { date: '2026-12-16' }, session({ kind: 'individual', amountVnd: 0 }));
  assert.equal(found.ok, true);
  assert.ok(found.result.places.length > 0, 'free places exist that evening');
  for (const place of found.result.places) assert.equal(cheapest(place.placeId), 0, place.placeId);
});

test('a roomy budget offers what it always did, places that cost money included', () => {
  const found = tools.call('search_places', { date: '2026-12-16' }, session({ kind: 'individual', amountVnd: 10_000_000 }));
  assert.ok(found.result.places.some((place) => cheapest(place.placeId) > 0));
  assert.equal(found.result.places.length, 20);
});

test('the lowest cap and the group total both bind the search', () => {
  const lowCap = tools.call('search_places', { date: '2026-12-16' }, session({ kind: 'group', totalVnd: 10_000_000, memberCapsVnd: [30_000, 5_000_000, 5_000_000] }));
  for (const place of lowCap.result.places) assert.ok(cheapest(place.placeId) <= 30_000, place.placeId);
  const lowTotal = tools.call('search_places', { date: '2026-12-16' }, session({ kind: 'group', totalVnd: 90_000, memberCapsVnd: [5_000_000, 5_000_000, 5_000_000] }));
  for (const place of lowTotal.result.places) assert.ok(cheapest(place.placeId) * 3 <= 90_000, place.placeId);
});

// A decent fake model: scores by interest match and frames the best places.
const fakeModel = {
  name: 'claude-opus-5-5',
  async generate({ input }) {
    const ranked = input.places.map((place) => ({ place, score: input.members.reduce((total, member) => total + member.interests.filter((interest) => place.interests.includes(interest)).length, 0) }))
      .sort((first, second) => second.score - first.score).slice(0, 12);
    const candidates = ranked.map(({ place }) => ({ placeId: place.placeId, date: Object.keys(place.openings)[0], partOfDay: 'evening', scores: input.members.map(() => 6), reasoning: 'Fits the interests.' }));
    return { output: { candidates }, usage: { inputTokens: 10, outputTokens: 5 }, model: 'claude-opus-5-5' };
  }
};

test('a group with a total of 0 still gets a valid evening plan in the agent command, on a wet afternoon', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atp-zero-'));
  const dataDir = join(root, 'data');
  await mkdir(dataDir);
  for (const file of ['places.json', 'menu_items.json', 'travel_time_matrix.json']) await copyFile(join(sharedDir, file), join(dataDir, file));
  const weather = JSON.parse(await readFile(join(sharedDir, 'weather.json'), 'utf8'));
  for (const day of Object.values(weather.days)) day.rain = day.rain.map((percent, hour) => (hour >= 13 && hour < 18 ? 85 : percent));
  await writeFile(join(dataDir, 'weather.json'), JSON.stringify(weather));
  const line = { id: 'zero', asOf: '2026-12-14', dates: ['2026-12-16'], hours: { from: '17:00', to: '23:30' }, startingPoint: 'p019', budget: { kind: 'group', total: 0, members: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] }, interests: { m1: ['entertainment'], m2: ['family'], m3: ['music'] } };
  const requestsPath = join(root, 'requests.jsonl');
  await writeFile(requestsPath, `${JSON.stringify(line)}\n`);
  await runPlanFile({ dataDir, requestsPath, outDir: join(root, 'out'), model: fakeModel });
  const [plan] = (await readFile(join(root, 'out', 'plans.jsonl'), 'utf8')).trim().split('\n').map((text) => JSON.parse(text));
  assert.equal(plan.status, 'ok', JSON.stringify(plan.error ?? plan.issues));
  assert.ok(plan.stops.length >= 1);
  assert.deepEqual(plan.perPersonCost, { m1: 0, m2: 0, m3: 0 });
});
