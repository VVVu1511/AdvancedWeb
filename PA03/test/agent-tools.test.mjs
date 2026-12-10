import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TOOL_DEFINITIONS, TOOL_NAMES, createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const published = await loadPlaceData(fileURLToPath(new URL('../atp-data-export/', import.meta.url)));
const profiles = createProfileStore([
  { userId: 'u-owner', interests: ['history', 'culture'], visitedPlaceIds: ['f01'] },
  { userId: 'u-friend', interests: ['cafe'], visitedPlaceIds: [] },
  { userId: 'u-stranger', interests: ['nightlife'], visitedPlaceIds: [] }
]);
const groups = { g1: ['u-owner', 'u-friend'], g2: ['u-stranger'] };
// The server's membership check: only a member may read a group's members.
const groupMembers = (groupId, userId) => (groups[groupId]?.includes(userId) ? [...groups[groupId]] : null);
const weather = createWeatherTable(
  [8, 9, 10].map((hour) => ({ hour: `2026-12-11T${String(hour).padStart(2, '0')}:00:00+07:00`, rainProbability: hour / 10 })),
  { holidays: [{ date: '2026-12-25', name: 'Christmas' }] }
);
const validatorCalls = [];
const validatePlan = (input) => { validatorCalls.push(input); return [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }]; };
const tools = createTools({ data, profiles, groupMembers, weather, validatePlan });
const solo = { userId: 'u-owner', groupId: null, budget: { kind: 'individual', amountVnd: 500_000 } };
const group = { userId: 'u-owner', groupId: 'g1', budget: { kind: 'group', totalVnd: 1_000_000, memberCapsVnd: [400_000, 300_000] } };
const stops = [
  { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:30:00+07:00' },
  { placeId: 'f02', itemIds: ['f02-m1', 'f02-m3'], startAt: '2026-12-11T15:00:00+07:00', endAt: '2026-12-11T16:00:00+07:00' }
];
const errorCode = (outcome) => (outcome.ok ? null : outcome.error.code);

test('there are exactly the seven tools of the brief, each with a strict JSON schema', () => {
  assert.deepEqual(TOOL_NAMES, ['get_profile', 'search_places', 'get_menu', 'get_travel_time', 'get_weather', 'compute_cost', 'validate_plan']);
  for (const name of TOOL_NAMES) {
    const { description, input_schema: schema } = TOOL_DEFINITIONS[name];
    assert.ok(description.length > 20, name);
    assert.equal(schema.type, 'object', name);
    assert.equal(schema.additionalProperties, false, name);
  }
  assert.equal(errorCode(tools.call('read_database', {}, solo)), 'unknown-tool');
});

test('get_profile reads the session user and group, never an id from the arguments', () => {
  const outcome = tools.call('get_profile', {}, group);
  assert.deepEqual(outcome, { ok: true, result: { members: [
    { member: 1, interests: ['history', 'culture'], visitedPlaceIds: ['f01'] },
    { member: 2, interests: ['cafe'], visitedPlaceIds: [] }
  ] } });
  assert.doesNotMatch(JSON.stringify(outcome), /u-owner|u-friend/, 'user ids never reach the model');
  assert.equal(tools.call('get_profile', {}, solo).result.members.length, 1);
  for (const injected of [{ userId: 'u-stranger' }, { groupId: 'g2' }, { member: 2 }]) {
    assert.equal(errorCode(tools.call('get_profile', injected, group)), 'invalid-arguments', JSON.stringify(injected));
  }
  assert.equal(errorCode(tools.call('get_profile', {}, { ...group, groupId: 'g2' })), 'forbidden', 'not a member of g2');
  assert.equal(errorCode(tools.call('get_profile', {}, { userId: null, groupId: null })), 'forbidden', 'no session');
});

test('search_places offers only eligible places, with filters checked', () => {
  const all = tools.call('search_places', {}, solo).result.places.map((place) => place.placeId);
  assert.deepEqual([...all].sort(), ['f01', 'f02', 'f03', 'f04', 'f05'], 'f06 has no menu and is never a candidate');
  assert.deepEqual(tools.call('search_places', { category: 'cafe' }, solo).result.places.map((place) => place.placeId), ['f02']);
  assert.deepEqual(tools.call('search_places', { priceLevelMax: 1, district: 'quan 5' }, solo).result.places.map((place) => place.placeId), ['f05']);
  const ranked = tools.call('search_places', { interests: ['nightlife', 'local_life'] }, solo).result.places.map((place) => place.placeId);
  assert.deepEqual(ranked.slice(0, 2), ['f04', 'f05'], 'best interest match first');
  assert.equal(tools.call('search_places', { limit: 2 }, solo).result.places.length, 2);
  for (const bad of [{ category: 'casino' }, { priceLevelMax: 5 }, { interests: ['karaoke'] }, { limit: 0 }, { userId: 'u-stranger' }, { openAt: '2026-12-11T09:00:00' }]) {
    assert.equal(errorCode(tools.call('search_places', bad, solo)), 'invalid-arguments', JSON.stringify(bad));
  }
});

test('search_places reads opening hours in Vietnam time, with every opening period', () => {
  const openMondayMorning = tools.call('search_places', { openAt: '2026-12-14T09:00:00+07:00' }, solo).result.places.map((place) => place.placeId);
  assert.ok(!openMondayMorning.includes('f01'), 'the museum is closed on Monday');
  const openAtNoon = tools.call('search_places', { openAt: '2026-12-11T05:00:00Z' }, solo).result.places.map((place) => place.placeId);
  assert.ok(!openAtNoon.includes('f02'), '05:00Z is 12:00 in Vietnam, during the cafe midday break');
  const window = { dates: ['2026-12-11'], from: '21:30', to: '23:30' };
  const evening = tools.call('search_places', { openOn: window }, solo).result.places;
  assert.deepEqual(evening.map((place) => place.placeId).sort(), ['f04', 'f05']);
  // Only the open time inside the asked window: the bar opens at 19:00 and closes at 02:00.
  assert.deepEqual(evening.find((place) => place.placeId === 'f04').openings, [{ opensAt: '2026-12-11T21:30:00+07:00', closesAt: '2026-12-11T23:30:00+07:00' }]);
});

test('search_places matches the published district names, old and new', () => {
  const quan1 = published.eligiblePlaces().filter((place) => place.district === 'Quận 1').length;
  const tools2 = createTools({ data: published, profiles, groupMembers, weather, validatePlan });
  const found = tools2.call('search_places', { district: '1', limit: 30 }, solo).result.places;
  assert.equal(found.length, Math.min(quan1, 30));
  assert.ok(found.every((place) => place.district === 'Quận 1'), '"1" is Quận 1, not Quận 10');
  const thuDuc = tools2.call('search_places', { district: 'Thu Duc', limit: 30 }, solo).result.places;
  assert.deepEqual([...new Set(thuDuc.map((place) => place.district))].sort(), ['Thủ Đức', 'Thủ Đức (Quận 2)', 'Thủ Đức (Quận 9)']);
});

test('get_menu returns the items of several eligible places at once', () => {
  const { menus } = tools.call('get_menu', { placeIds: ['f02', 'f03'] }, solo).result;
  assert.deepEqual(menus, [
    { placeId: 'f02', items: [
      { itemId: 'f02-m1', name: data.item('f02-m1').name, kind: 'drink', priceVnd: 30_000 },
      { itemId: 'f02-m2', name: data.item('f02-m2').name, kind: 'drink', priceVnd: 45_000 },
      { itemId: 'f02-m3', name: data.item('f02-m3').name, kind: 'food', priceVnd: 50_000 }
    ] },
    { placeId: 'f03', items: [{ itemId: 'f03-m1', name: data.item('f03-m1').name, kind: 'ticket', priceVnd: 0 }] }
  ]);
  for (const bad of [{ placeIds: [] }, { placeIds: ['f06'] }, { placeIds: ['nope'] }, { placeIds: ['f02', 'f02'] }, { placeIds: Array.from({ length: 21 }, (_, i) => `f${i}`) }]) {
    assert.equal(errorCode(tools.call('get_menu', bad, solo)), 'invalid-arguments', JSON.stringify(bad));
  }
});

test('get_travel_time returns motorbike minutes in each direction', () => {
  const { placeIds, minutes } = tools.call('get_travel_time', { placeIds: ['f01', 'f02', 'f03'] }, solo).result;
  assert.deepEqual(placeIds, ['f01', 'f02', 'f03']);
  assert.deepEqual(minutes, [[0, 9, 13], [11, 0, 9], [15, 11, 0]], 'the matrix is not symmetric');
  assert.equal(errorCode(tools.call('get_travel_time', { placeIds: ['f01'] }, solo)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('get_travel_time', { placeIds: ['f01', 'nope'] }, solo)), 'invalid-arguments');
});

test('get_weather returns hourly rain in Vietnam time and the public holidays', () => {
  assert.deepEqual(tools.call('get_weather', { dates: ['2026-12-11', '2026-12-25'] }, solo).result, {
    hourly: [
      { hour: '2026-12-11T08:00:00+07:00', rainProbability: 0.8 },
      { hour: '2026-12-11T09:00:00+07:00', rainProbability: 0.9 },
      { hour: '2026-12-11T10:00:00+07:00', rainProbability: 1 }
    ],
    holidays: [{ date: '2026-12-25', name: 'Christmas' }],
    hoursWithoutForecast: 45,
    rainThreshold: 0.6
  });
  assert.equal(errorCode(tools.call('get_weather', { dates: ['2026-02-30'] }, solo)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('get_weather', { dates: ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'] }, solo)), 'invalid-arguments');
});

test('compute_cost is plain code over the session budget; the model cannot pass totals or budgets', () => {
  const { result } = tools.call('compute_cost', { stops }, group);
  assert.deepEqual(result.perStop.map((stop) => stop.perPersonVnd), [60_000, 80_000], 'the ticket is counted once');
  assert.equal(result.perPersonVnd, 140_000);
  assert.equal(result.groupTotalVnd, 280_000);
  assert.equal(result.perPersonLimitVnd, 300_000);
  assert.deepEqual(result.issues, []);
  assert.equal(errorCode(tools.call('compute_cost', { stops, budget: { kind: 'individual', amountVnd: 1e9 } }, group)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('compute_cost', { stops: [{ ...stops[0], totalVnd: 0 }] }, group)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('compute_cost', { stops }, { ...group, budget: undefined })), 'forbidden', 'no budget in the session');
});

test('validate_plan checks the schema, then runs the backend validator with the session budget', () => {
  validatorCalls.length = 0;
  const outcome = tools.call('validate_plan', { stops }, group);
  assert.deepEqual(outcome, { ok: true, result: { valid: false, issues: [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }] } });
  assert.equal(validatorCalls.length, 1);
  assert.deepEqual(validatorCalls[0].plan, { stops });
  assert.equal(validatorCalls[0].budget, group.budget);
  assert.equal(validatorCalls[0].groupId, 'g1');
  const shape = tools.call('validate_plan', { stops: [{ ...stops[0], itemId: 'f01-m1' }] }, group);
  assert.equal(shape.result.valid, false);
  assert.ok(shape.result.issues.every((issue) => issue.rule === 'schema'));
  assert.equal(validatorCalls.length, 1, 'a schedule with the wrong shape never reaches the validator');
});

test('tool results are copies: a caller cannot change the shared data', () => {
  const { result } = tools.call('get_menu', { placeIds: ['f02'] }, solo);
  result.menus[0].items[0].priceVnd = 1;
  assert.equal(tools.call('get_menu', { placeIds: ['f02'] }, solo).result.menus[0].items[0].priceVnd, 30_000);
});
