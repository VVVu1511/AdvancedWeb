import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatVietnamInstant,
  hasOpeningPeriods,
  isOpenAt,
  isOpenThroughout,
  openingsBetween,
  parseClock,
  parseInstant,
  toVietnamLocal
} from '../src/vn-time.mjs';

// Opening hours in the product owners' format (atp-data-export/README.md):
// local Vietnam time (UTC+7), "HH:MM", and a closing time past 24:00 belongs
// to the day the period starts.
const museum = { mon: [], tue: [['07:30', '17:30']], wed: [['07:30', '17:30']], thu: [['07:30', '17:30']], fri: [['07:30', '17:30']], sat: [['07:30', '17:30']], sun: [['07:30', '17:30']] };
const cafeWithBreak = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, [['06:00', '11:00'], ['14:00', '20:00']]]));
const nightStreet = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, [['19:00', '26:00']]]));
const allDay = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, [['00:00', '24:00']]]));

test('parseInstant accepts ISO 8601 instants with an explicit offset only', () => {
  assert.equal(parseInstant('2026-12-11T09:00:00+07:00'), Date.UTC(2026, 11, 11, 2, 0));
  assert.equal(parseInstant('2026-12-11T02:00:00Z'), Date.UTC(2026, 11, 11, 2, 0));
  assert.equal(parseInstant('2026-12-11T02:00:00.250Z'), Date.UTC(2026, 11, 11, 2, 0, 0, 250));
  assert.equal(parseInstant('2026-12-11T09:00+07:00'), Date.UTC(2026, 11, 11, 2, 0));
  assert.equal(parseInstant('2026-12-11T09:00:00'), null, 'a time without an offset is ambiguous');
  assert.equal(parseInstant('2026-02-30T09:00:00+07:00'), null);
  assert.equal(parseInstant('2026-12-11T24:00:00+07:00'), null);
  assert.equal(parseInstant('tomorrow at nine'), null);
  assert.equal(parseInstant(1765418400000), null);
});

test('toVietnamLocal reads the weekday and minute in Vietnam, whatever offset the instant uses', () => {
  assert.deepEqual(toVietnamLocal('2026-12-11T02:00:00Z'), { date: '2026-12-11', weekday: 'fri', minuteOfDay: 540 });
  assert.deepEqual(toVietnamLocal('2026-12-11T09:00:00+07:00'), { date: '2026-12-11', weekday: 'fri', minuteOfDay: 540 });
  assert.deepEqual(toVietnamLocal('2026-12-12T23:30:00Z'), { date: '2026-12-13', weekday: 'sun', minuteOfDay: 390 }, '23:30 UTC on Saturday is 06:30 on Sunday in Vietnam');
  assert.equal(toVietnamLocal('not a time'), null);
});

test('parseClock reads HH:MM, including closing times past midnight', () => {
  assert.equal(parseClock('07:30'), 450);
  assert.equal(parseClock('24:00'), 1440);
  assert.equal(parseClock('26:00'), 1560);
  assert.equal(parseClock('7:30'), null);
  assert.equal(parseClock('25:60'), null);
  assert.equal(parseClock('49:00'), null);
});

test('isOpenAt uses Vietnam time, so a closed museum is not reported open', () => {
  assert.equal(isOpenAt(museum, '2026-12-11T09:00:00+07:00'), true, 'Friday 09:00 in Vietnam');
  assert.equal(isOpenAt(museum, '2026-12-11T02:00:00Z'), true, 'the same instant written in UTC');
  assert.equal(isOpenAt(museum, '2026-12-11T19:00:00+07:00'), false, 'Friday 19:00 is after closing');
  assert.equal(isOpenAt(museum, '2026-12-14T10:00:00+07:00'), false, 'closed all Monday');
});

test('isOpenAt respects every opening period, including a midday break', () => {
  assert.equal(isOpenAt(cafeWithBreak, '2026-12-11T10:00:00+07:00'), true);
  assert.equal(isOpenAt(cafeWithBreak, '2026-12-11T12:00:00+07:00'), false);
  assert.equal(isOpenAt(cafeWithBreak, '2026-12-11T14:00:00+07:00'), true, 'opening time is inclusive');
  assert.equal(isOpenAt(cafeWithBreak, '2026-12-11T20:00:00+07:00'), false, 'closing time is exclusive');
});

test('a period that closes after 24:00 covers the early hours of the next day', () => {
  assert.equal(isOpenAt(nightStreet, '2026-12-12T23:00:00+07:00'), true);
  assert.equal(isOpenAt(nightStreet, '2026-12-13T00:30:00+07:00'), true, 'Saturday 19:00-26:00 is still open at 00:30 on Sunday');
  assert.equal(isOpenAt(nightStreet, '2026-12-13T02:30:00+07:00'), false);
  assert.equal(isOpenAt(nightStreet, '2026-12-12T18:00:00+07:00'), false);
});

test('isOpenThroughout requires the whole visit to fit in opening time', () => {
  assert.equal(isOpenThroughout(museum, '2026-12-11T09:00:00+07:00', '2026-12-11T11:00:00+07:00'), true);
  assert.equal(isOpenThroughout(museum, '2026-12-11T17:00:00+07:00', '2026-12-11T18:00:00+07:00'), false);
  assert.equal(isOpenThroughout(museum, '2026-12-14T09:00:00+07:00', '2026-12-14T10:00:00+07:00'), false, 'closed weekday');
  assert.equal(isOpenThroughout(cafeWithBreak, '2026-12-11T10:30:00+07:00', '2026-12-11T14:30:00+07:00'), false, 'a visit cannot span the midday break');
  assert.equal(isOpenThroughout(nightStreet, '2026-12-12T23:00:00+07:00', '2026-12-13T01:30:00+07:00'), true);
  assert.equal(isOpenThroughout(allDay, '2026-12-11T23:30:00+07:00', '2026-12-12T00:30:00+07:00'), true, 'back-to-back periods are continuous opening time');
  assert.equal(isOpenThroughout(museum, '2026-12-11T11:00:00+07:00', '2026-12-11T09:00:00+07:00'), false, 'end before start');
  assert.equal(isOpenThroughout(museum, '2026-12-11T09:00:00', '2026-12-11T10:00:00+07:00'), false, 'invalid instant');
});

test('hasOpeningPeriods rejects missing, empty, and malformed opening hours', () => {
  assert.equal(hasOpeningPeriods(museum), true);
  assert.equal(hasOpeningPeriods(nightStreet), true);
  assert.equal(hasOpeningPeriods(undefined), false);
  assert.equal(hasOpeningPeriods({ mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }), false);
  assert.equal(hasOpeningPeriods({ ...museum, tue: [['17:30', '07:30']] }), false, 'opening must precede closing');
  assert.equal(hasOpeningPeriods({ ...museum, tue: [['7:30', '17:30']] }), false);
  assert.equal(hasOpeningPeriods({ tue: [['07:30', '17:30']] }), false, 'all seven weekdays are required');
});

test('formatVietnamInstant writes any instant in Vietnam time with its offset', () => {
  assert.equal(formatVietnamInstant(Date.parse('2026-12-11T02:15:00Z')), '2026-12-11T09:15:00+07:00');
  assert.equal(formatVietnamInstant(Date.parse('2026-12-11T17:00:00Z')), '2026-12-12T00:00:00+07:00');
});

test('openingsBetween lists the opening periods that overlap a window, in Vietnam time', () => {
  const cafe = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, [['06:00', '11:00'], ['14:00', '20:00']]]));
  assert.deepEqual(openingsBetween(cafe, '2026-12-11T10:00:00+07:00', '2026-12-11T15:00:00+07:00'), [
    { opensAt: '2026-12-11T06:00:00+07:00', closesAt: '2026-12-11T11:00:00+07:00' },
    { opensAt: '2026-12-11T14:00:00+07:00', closesAt: '2026-12-11T20:00:00+07:00' }
  ]);
  assert.deepEqual(openingsBetween(cafe, '2026-12-11T11:00:00+07:00', '2026-12-11T14:00:00+07:00'), [], 'the midday break has no opening');
  assert.deepEqual(openingsBetween(museum, '2026-12-14T08:00:00+07:00', '2026-12-14T18:00:00+07:00'), [], 'closed on Monday');
  const bar = { ...cafe, sat: [['19:00', '26:00']] };
  assert.deepEqual(openingsBetween(bar, '2026-12-13T00:00:00+07:00', '2026-12-13T05:00:00+07:00'), [
    { opensAt: '2026-12-12T19:00:00+07:00', closesAt: '2026-12-13T02:00:00+07:00' }
  ], 'Saturday night runs into Sunday');
  assert.deepEqual(openingsBetween(cafe, 'bad', '2026-12-11T15:00:00+07:00'), []);
});
