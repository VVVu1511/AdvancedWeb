import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlaceData } from '../src/place-data.mjs';
import { dayWindows, tripWindowIssues, validateTripRequest } from '../src/trip-request.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const request = (overrides = {}) => ({
  dates: ['2026-12-11'],
  dayStart: '08:00',
  dayEnd: '22:00',
  budget: { kind: 'individual', amountVnd: 1_000_000 },
  ...overrides
});
const paths = (result) => result.issues.map((issue) => issue.path);

test('a one to three day request with a budget is accepted', () => {
  assert.deepEqual(validateTripRequest(request()), { ok: true, issues: [] });
  const threeDays = request({
    dates: ['2026-12-11', '2026-12-12', '2026-12-13'],
    budget: { kind: 'group', totalVnd: 3_000_000, memberCapsVnd: [1_000_000, 800_000] },
    interests: ['museum', 'street food'],
    start: { placeId: 'f03' }
  });
  assert.deepEqual(validateTripRequest(threeDays, { data }), { ok: true, issues: [] });
});

test('dates are one to three real calendar days, unique and in order', () => {
  assert.deepEqual(paths(validateTripRequest(request({ dates: [] }))), ['$.dates']);
  assert.deepEqual(paths(validateTripRequest(request({ dates: ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'] }))), ['$.dates']);
  assert.deepEqual(paths(validateTripRequest(request({ dates: ['2026-02-30'] }))), ['$.dates[0]']);
  assert.deepEqual(paths(validateTripRequest(request({ dates: ['11/12/2026'] }))), ['$.dates[0]']);
  assert.deepEqual(paths(validateTripRequest(request({ dates: ['2026-12-12', '2026-12-11'] }))), ['$.dates[1]']);
  assert.deepEqual(paths(validateTripRequest(request({ dates: ['2026-12-11', '2026-12-11'] }))), ['$.dates[1]']);
});

test('the day window is local Vietnam clock time, start before end, ending by midnight', () => {
  assert.deepEqual(paths(validateTripRequest(request({ dayStart: '8:00' }))), ['$.dayStart']);
  assert.deepEqual(paths(validateTripRequest(request({ dayStart: '22:00', dayEnd: '08:00' }))), ['$.dayEnd']);
  assert.deepEqual(paths(validateTripRequest(request({ dayEnd: '26:00' }))), ['$.dayEnd']);
  assert.equal(validateTripRequest(request({ dayEnd: '24:00' })).ok, true);
});

test('identity never comes from the request body; it comes from the session', () => {
  for (const field of ['userId', 'groupId', 'email', 'members', 'ownerId']) {
    const result = validateTripRequest(request({ [field]: 'someone-else' }));
    assert.equal(result.ok, false, field);
    assert.deepEqual(paths(result), [`$.${field}`]);
  }
});

test('the budget is checked by the shared spending contract', () => {
  const result = validateTripRequest(request({ budget: { kind: 'group', totalVnd: 1, memberCapsVnd: [] } }));
  assert.deepEqual(paths(result), ['$.budget']);
  assert.deepEqual(paths(validateTripRequest(request({ budget: undefined }))), ['$.budget']);
});

test('interests are a short list of short strings, and a start place must exist', () => {
  assert.deepEqual(paths(validateTripRequest(request({ interests: 'museum' }))), ['$.interests']);
  assert.deepEqual(paths(validateTripRequest(request({ interests: ['x'.repeat(41)] }))), ['$.interests[0]']);
  assert.deepEqual(paths(validateTripRequest(request({ start: { placeId: 'invented' } }), { data })), ['$.start.placeId']);
  assert.deepEqual(paths(validateTripRequest(request({ start: { placeId: 'f03', lat: 10 } }))), ['$.start.lat']);
  assert.deepEqual(paths(validateTripRequest('plan me a trip')), ['$']);
});

test('day windows are absolute instants with the Vietnam offset', () => {
  assert.deepEqual(dayWindows(request({ dates: ['2026-12-11', '2026-12-12'], dayEnd: '24:00' })), [
    { date: '2026-12-11', weekday: 'fri', startAt: '2026-12-11T08:00:00+07:00', endAt: '2026-12-12T00:00:00+07:00' },
    { date: '2026-12-12', weekday: 'sat', startAt: '2026-12-12T08:00:00+07:00', endAt: '2026-12-13T00:00:00+07:00' }
  ]);
  assert.throws(() => dayWindows(request({ dates: [] })), TypeError);
});

test('every stop must lie inside one day of the trip, between its day start and day end', () => {
  const trip = { dates: ['2026-12-18', '2026-12-19'], dayStart: '08:00', dayEnd: '21:00', budget: { kind: 'individual', amountVnd: 1 } };
  const stop = (startAt, endAt) => ({ placeId: 'p001', itemIds: ['x'], startAt, endAt });
  assert.deepEqual(tripWindowIssues({ stops: [
    stop('2026-12-18T08:00:00+07:00', '2026-12-18T09:00:00+07:00'),
    stop('2026-12-19T20:00:00+07:00', '2026-12-19T21:00:00+07:00'),
    stop('2026-12-18T01:00:00Z', '2026-12-18T02:00:00Z')
  ] }, trip), []);
  const issues = tripWindowIssues({ stops: [
    stop('2026-12-17T10:00:00+07:00', '2026-12-17T11:00:00+07:00'),
    stop('2026-12-18T07:30:00+07:00', '2026-12-18T08:30:00+07:00'),
    stop('2026-12-18T20:30:00+07:00', '2026-12-19T08:30:00+07:00')
  ] }, trip);
  assert.deepEqual(issues.map((issue) => [issue.rule, issue.stopIndex]), [['trip-window', 0], ['trip-window', 1], ['trip-window', 2]]);
  assert.match(issues[0].detail, /18\/12|2026-12-18/);
});
