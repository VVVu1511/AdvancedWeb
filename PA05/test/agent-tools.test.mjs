import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TOOL_DEFINITIONS, TOOL_NAMES, createTools } from '../src/agent-tools.mjs';
import { loadPlaceData } from '../src/place-data.mjs';
import { createProfileStore } from '../src/profiles.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// Contract C4 (version 4): the seven tools take exactly the arguments of the
// lecturer's tool-call log (travel-eval/README.md, Tool-call log). The user,
// the group, the budget and the trip hours come from the session (ctx).
const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const published = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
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
const trip = { dayStart: '08:00', dayEnd: '22:00' };
const solo = { userId: 'u-owner', groupId: null, budget: { kind: 'individual', amountVnd: 500_000 }, trip };
const group = { userId: 'u-owner', groupId: 'g1', budget: { kind: 'group', totalVnd: 1_000_000, memberCapsVnd: [400_000, 300_000] }, trip };
const stops = [
  { date: '2026-12-11', place: 'f01', start: '09:00', end: '10:30', items: [{ item: 'f01-m1' }] },
  { date: '2026-12-11', place: 'f02', start: '15:00', end: '16:00', items: [{ item: 'f02-m1' }, { item: 'f02-m3' }] }
];
const errorCode = (outcome) => (outcome.ok ? null : outcome.error.code);
const ids = (outcome) => outcome.result.places.map((place) => place.placeId);

test('get_profile refuses a user the membership lookup does not list, even if the lookup answers with a group', () => {
  // A lookup that returns another group's members must not open a profile.
  const wrongGroup = createTools({ data, profiles, groupMembers: () => ['u-stranger'], weather, validatePlan });
  const outsider = { userId: 'u-owner', groupId: 'g1', budget: { kind: 'individual', amountVnd: 500_000 }, trip };
  assert.equal(errorCode(wrongGroup.call('get_profile', { member: 'm1' }, outsider)), 'forbidden');
});

test('there are exactly the seven tools, each with the eval\'s arguments and no other', () => {
  assert.deepEqual(TOOL_NAMES, ['get_profile', 'search_places', 'get_menu', 'get_travel_time', 'get_weather', 'compute_cost', 'validate_plan']);
  const argumentsOf = Object.fromEntries(TOOL_NAMES.map((name) => {
    const { description, input_schema: schema } = TOOL_DEFINITIONS[name];
    assert.ok(description.length > 20, name);
    assert.equal(schema.type, 'object', name);
    assert.equal(schema.additionalProperties, false, name);
    return [name, { required: [...schema.required].sort(), all: Object.keys(schema.properties).sort() }];
  }));
  assert.deepEqual(argumentsOf, {
    get_profile: { required: ['member'], all: ['member'] },
    search_places: { required: [], all: ['date', 'district', 'priceLevel', 'setting', 'time', 'type'] },
    get_menu: { required: ['place'], all: ['place'] },
    get_travel_time: { required: ['from', 'to'], all: ['from', 'to'] },
    get_weather: { required: ['date'], all: ['date', 'hour'] },
    compute_cost: { required: ['stops'], all: ['stops'] },
    validate_plan: { required: ['stops'], all: ['stops'] }
  });
  assert.equal(errorCode(tools.call('read_database', {}, solo)), 'unknown-tool');
});

test('get_profile reads one member of the session\'s party by label, never an account id', () => {
  assert.deepEqual(tools.call('get_profile', { member: 'me' }, solo), { ok: true, result: { member: 'me', interests: ['history', 'culture'], visitedPlaceIds: ['f01'] } });
  assert.deepEqual(tools.call('get_profile', { member: 'm2' }, group).result, { member: 'm2', interests: ['cafe'], visitedPlaceIds: [] });
  for (const injected of [{ member: 'u-stranger' }, { member: 'u-friend' }, { member: 'm3' }, { member: 'me' }]) {
    assert.equal(errorCode(tools.call('get_profile', injected, group)), 'invalid-arguments', JSON.stringify(injected));
  }
  for (const injected of [{}, { member: 'm1', userId: 'u-stranger' }, { member: 'm1', groupId: 'g2' }, { member: 1 }]) {
    assert.equal(errorCode(tools.call('get_profile', injected, group)), 'invalid-arguments', JSON.stringify(injected));
  }
  assert.equal(errorCode(tools.call('get_profile', { member: 'm1' }, { ...group, groupId: 'g2' })), 'forbidden', 'not a member of g2');
  assert.equal(errorCode(tools.call('get_profile', { member: 'me' }, { userId: null, groupId: null })), 'forbidden', 'no session');
  const labelled = createTools({ data, profiles, groupMembers, weather, validatePlan, memberLabels: () => ['alpha', 'beta'] });
  assert.deepEqual(labelled.call('get_profile', { member: 'beta' }, group).result.interests, ['cafe'], 'the agent command labels members with the request\'s ids');
});

test('search_places offers only eligible places, filtered by type, district, setting and price level', () => {
  assert.deepEqual(ids(tools.call('search_places', {}, solo)).sort(), ['f01', 'f02', 'f03', 'f04', 'f05'], 'f06 has no menu and is never a candidate');
  assert.deepEqual(ids(tools.call('search_places', { type: 'cafe' }, solo)), ['f02']);
  assert.deepEqual(ids(tools.call('search_places', { priceLevel: 1, district: 'quan 5' }, solo)), ['f05']);
  assert.deepEqual(ids(tools.call('search_places', { setting: 'outdoor' }, solo)).sort(), ['f03', 'f04']);
  assert.deepEqual(ids(tools.call('search_places', {}, { ...solo, userId: 'u-stranger', interests: ['local_life'] })).slice(0, 2), ['f04', 'f05'], 'the party\'s and the trip\'s interests, from the session, rank the places');
  for (const bad of [{ type: 'casino' }, { priceLevel: 5 }, { setting: 'rooftop' }, { time: '09:00' }, { date: '2026-02-30' }, { date: '2026-12-11', time: '9am' }, { interests: ['nightlife'] }, { userId: 'u-stranger' }, { limit: 3 }]) {
    assert.equal(errorCode(tools.call('search_places', bad, solo)), 'invalid-arguments', JSON.stringify(bad));
  }
});

test('search_places with a date gives the opening periods of that date inside the trip hours; with a time, the places open then', () => {
  const monday = ids(tools.call('search_places', { date: '2026-12-14' }, solo));
  assert.ok(!monday.includes('f01'), 'the museum is closed on Monday');
  assert.ok(!ids(tools.call('search_places', { date: '2026-12-11', time: '12:00' }, solo)).includes('f02'), 'the cafe has a midday break');
  const evening = tools.call('search_places', { date: '2026-12-11' }, { ...solo, trip: { dayStart: '21:30', dayEnd: '23:30' } }).result;
  assert.equal(evening.date, '2026-12-11');
  assert.deepEqual(evening.places.map((place) => place.placeId).sort(), ['f04', 'f05']);
  // Only the open time inside the trip hours: the bar opens at 19:00 and closes at 02:00.
  assert.deepEqual(evening.places.find((place) => place.placeId === 'f04').openings, [{ from: '21:30', to: '23:30' }]);
  const cafe = tools.call('search_places', { date: '2026-12-11', type: 'cafe' }, solo).result.places[0];
  assert.deepEqual(cafe.openings, [{ from: '08:00', to: '11:00' }, { from: '14:00', to: '20:00' }], 'every opening period');
  assert.equal(cafe.openingHours, undefined, 'with a date, the periods of that date only');
  const late = tools.call('search_places', { date: '2026-12-11', type: 'market' }, { ...solo, trip: { dayStart: '20:00', dayEnd: '24:00' } }).result.places[0];
  assert.deepEqual(late.openings, [{ from: '20:00', to: '24:00' }], 'open until midnight is written 24:00');
});

test('search_places matches the published district names, old and new', () => {
  const quan1 = published.eligiblePlaces().filter((place) => place.district === 'Quận 1').length;
  const tools2 = createTools({ data: published, profiles, groupMembers, weather, validatePlan });
  // A budget that binds no place, so the count is the district's alone
  // (search_places leaves out places the session cannot afford at all).
  const anyPrice = { ...solo, budget: { kind: 'individual', amountVnd: 100_000_000 } };
  const found = tools2.call('search_places', { district: '1' }, anyPrice).result;
  assert.equal(found.total, quan1);
  assert.ok(found.places.every((place) => place.district === 'Quận 1'), '"1" is Quận 1, not Quận 10');
  const thuDuc = tools2.call('search_places', { district: 'Thu Duc' }, anyPrice).result.places;
  assert.deepEqual([...new Set(thuDuc.map((place) => place.district))].sort(), ['Thủ Đức', 'Thủ Đức (Quận 2)', 'Thủ Đức (Quận 9)']);
});

test('get_menu returns the items and tickets of one eligible place', () => {
  assert.deepEqual(tools.call('get_menu', { place: 'f02' }, solo).result, { place: 'f02', items: [
    { item: 'f02-m1', name: data.item('f02-m1').name, kind: 'drink', priceVnd: 30_000 },
    { item: 'f02-m2', name: data.item('f02-m2').name, kind: 'drink', priceVnd: 45_000 },
    { item: 'f02-m3', name: data.item('f02-m3').name, kind: 'food', priceVnd: 50_000 }
  ] });
  for (const bad of [{}, { place: 'f06' }, { place: 'nope' }, { place: ['f02'] }, { place: 'f02', placeIds: ['f03'] }]) {
    assert.equal(errorCode(tools.call('get_menu', bad, solo)), 'invalid-arguments', JSON.stringify(bad));
  }
});

test('get_travel_time returns motorbike minutes in one direction, from any place in the matrix', () => {
  assert.deepEqual(tools.call('get_travel_time', { from: 'f01', to: 'f02' }, solo).result, { from: 'f01', to: 'f02', minutes: 9 });
  assert.equal(tools.call('get_travel_time', { from: 'f02', to: 'f01' }, solo).result.minutes, 11, 'the matrix is not symmetric');
  assert.equal(tools.call('get_travel_time', { from: 'f06', to: 'f01' }, solo).result.minutes, 27, 'a start place need not be a candidate');
  for (const bad of [{ from: 'f01' }, { from: 'f01', to: 'nope' }, { placeIds: ['f01', 'f02'] }]) {
    assert.equal(errorCode(tools.call('get_travel_time', bad, solo)), 'invalid-arguments', JSON.stringify(bad));
  }
});

test('get_weather returns the hourly chance of rain in percent and the holiday of one date', () => {
  assert.deepEqual(tools.call('get_weather', { date: '2026-12-11' }, solo).result, {
    date: '2026-12-11',
    holiday: null,
    forecast: true,
    rain: [{ hour: 8, percent: 80 }, { hour: 9, percent: 90 }, { hour: 10, percent: 100 }],
    rainAbovePercentBlocksOutdoor: 60
  });
  assert.deepEqual(tools.call('get_weather', { date: '2026-12-11', hour: 9 }, solo).result.rain, [{ hour: 9, percent: 90 }]);
  assert.deepEqual(tools.call('get_weather', { date: '2026-12-25' }, solo).result, { date: '2026-12-25', holiday: 'Christmas', forecast: false, rain: [], rainAbovePercentBlocksOutdoor: 60 });
  for (const bad of [{ date: '2026-02-30' }, { dates: ['2026-12-11'] }, { date: '2026-12-11', hour: 24 }, { date: '2026-12-11', hour: '9' }]) {
    assert.equal(errorCode(tools.call('get_weather', bad, solo)), 'invalid-arguments', JSON.stringify(bad));
  }
});

test('compute_cost is plain code over the session budget, with the cost of each member by label', () => {
  const { result } = tools.call('compute_cost', { stops }, group);
  assert.deepEqual(result.perStop, [{ place: 'f01', perPersonVnd: 60_000 }, { place: 'f02', perPersonVnd: 80_000 }], 'the ticket is counted once');
  assert.equal(result.perPersonVnd, 140_000);
  assert.deepEqual(result.perPersonCost, { m1: 140_000, m2: 140_000 });
  assert.equal(result.groupTotalVnd, 280_000);
  assert.equal(result.perPersonLimitVnd, 300_000, 'the lowest cap binds everyone');
  assert.deepEqual(result.issues, []);
  assert.equal(errorCode(tools.call('compute_cost', { stops, budget: { kind: 'individual', amountVnd: 1e9 } }, group)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('compute_cost', { stops: [{ ...stops[0], totalVnd: 0 }] }, group)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('compute_cost', { stops: [{ ...stops[0], items: [{ item: 'f01-m1', qty: 2 }] }] }, group)), 'invalid-arguments');
  assert.equal(errorCode(tools.call('compute_cost', { stops }, { ...group, budget: undefined })), 'forbidden', 'no budget in the session');
  const unknown = tools.call('compute_cost', { stops: [{ ...stops[0], items: [{ item: 'f02-m1' }] }] }, solo).result;
  assert.equal(unknown.perPersonCost, null, 'an item from another place leaves no cost to report');
});

test('validate_plan checks the stops, then runs the trip\'s validator with the session budget', () => {
  validatorCalls.length = 0;
  const outcome = tools.call('validate_plan', { stops }, group);
  assert.deepEqual(outcome, { ok: true, result: { valid: false, issues: [{ rule: 'travel-gap', stopIndex: 1, detail: 'fake' }] } });
  assert.equal(validatorCalls.length, 1);
  assert.deepEqual(validatorCalls[0].plan, { stops: [
    { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:30:00+07:00' },
    { placeId: 'f02', itemIds: ['f02-m1', 'f02-m3'], startAt: '2026-12-11T15:00:00+07:00', endAt: '2026-12-11T16:00:00+07:00' }
  ] });
  assert.equal(validatorCalls[0].budget, group.budget);
  assert.equal(validatorCalls[0].groupId, 'g1');
  for (const broken of [[{ ...stops[0], start: '9am' }], [{ ...stops[0], items: [] }], [{ ...stops[0], itemId: 'f01-m1' }]]) {
    const shape = tools.call('validate_plan', { stops: broken }, group);
    assert.equal(shape.result.valid, false, JSON.stringify(broken));
    assert.ok(shape.result.issues.length > 0 && shape.result.issues.every((issue) => issue.rule === 'schema'));
  }
  assert.equal(validatorCalls.length, 1, 'a schedule with the wrong shape never reaches the validator');
});

test('tool results are copies: a caller cannot change the shared data', () => {
  const { result } = tools.call('get_menu', { place: 'f02' }, solo);
  result.items[0].priceVnd = 1;
  assert.equal(tools.call('get_menu', { place: 'f02' }, solo).result.items[0].priceVnd, 30_000);
});

test('the scheduler checks money with the same code as compute_cost, without a logged call', () => {
  const ours = [{ placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:30:00+07:00' }];
  const spending = tools.spendingOf(ours, group);
  assert.equal(spending.perPersonVnd, 60_000);
  assert.deepEqual(spending.issues, []);
  assert.equal(tools.spendingOf([{ ...ours[0], itemIds: ['f01-m1', 'f01-m2'] }], { ...solo, budget: { kind: 'individual', amountVnd: 80_000 } }).issues[0].rule, 'spending');
  assert.throws(() => tools.spendingOf(ours, { ...group, budget: undefined }));
});
