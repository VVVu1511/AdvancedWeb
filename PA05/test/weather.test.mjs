import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlaceData } from '../src/place-data.mjs';
import { RAIN_THRESHOLD, createWeatherTable, isRainy, rainIssues } from '../src/weather.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const hour = (h) => `2026-12-11T${String(h).padStart(2, '0')}:00:00+07:00`;
// Friday 11/12/2026, local Vietnam time: dry morning, rain from 09:00 to 11:00.
const forecast = [
  { hour: hour(7), rainProbability: 0.1 },
  { hour: hour(8), rainProbability: 0.6 },
  { hour: hour(9), rainProbability: 0.9 },
  { hour: hour(10), rainProbability: 0.7 },
  { hour: hour(11), rainProbability: 0.2 }
];
const weather = createWeatherTable(forecast, { holidays: [{ date: '2026-12-25', name: 'Christmas' }] });

test('rain is blocked above 60 percent, as in the product owners README', () => {
  assert.equal(RAIN_THRESHOLD, 0.6);
  assert.equal(isRainy(0.6), false);
  assert.equal(isRainy(0.61), true);
  assert.equal(isRainy(null), false, 'no forecast is not a rain forecast');
});

test('the probability is read for the hour that contains the instant, in any offset', () => {
  assert.equal(weather.rainProbabilityAt('2026-12-11T09:15:00+07:00'), 0.9);
  assert.equal(weather.rainProbabilityAt('2026-12-11T02:15:00Z'), 0.9, '02:15Z is 09:15 in Vietnam');
  assert.equal(weather.rainProbabilityAt('2026-12-11T12:00:00+07:00'), null, 'outside the forecast');
  assert.equal(weather.rainProbabilityAt('not a time'), null);
});

test('a visit uses the worst hour it touches, not only its start', () => {
  assert.equal(weather.maxRainProbabilityDuring('2026-12-11T07:00:00+07:00', '2026-12-11T08:00:00+07:00'), 0.1, 'the end is exclusive');
  assert.equal(weather.maxRainProbabilityDuring('2026-12-11T08:30:00+07:00', '2026-12-11T09:45:00+07:00'), 0.9);
  assert.equal(weather.maxRainProbabilityDuring('2026-12-11T10:30:00+07:00', '2026-12-11T12:30:00+07:00'), 0.7, 'a rainy hour counts beside an hour without a forecast');
  assert.equal(weather.maxRainProbabilityDuring('2026-12-11T12:00:00+07:00', '2026-12-11T13:00:00+07:00'), null, 'an hour without a forecast is unknown, never dry');
});

test('holidays are looked up by local date', () => {
  assert.equal(weather.isHoliday('2026-12-25'), true);
  assert.equal(weather.holidayName('2026-12-25'), 'Christmas');
  assert.equal(weather.isHoliday('2026-12-11'), false);
});

test('invalid forecasts are refused when the table is built', () => {
  assert.throws(() => createWeatherTable([{ hour: hour(9), rainProbability: 90 }]), TypeError, 'probabilities are 0 to 1, not percent');
  assert.throws(() => createWeatherTable([{ hour: '2026-12-11T09:30:00+07:00', rainProbability: 0.5 }]), TypeError, 'hours start on the hour');
  assert.throws(() => createWeatherTable([{ hour: '2026-12-11T09:00:00', rainProbability: 0.5 }]), TypeError, 'an offset is required');
  assert.throws(() => createWeatherTable([forecast[0], forecast[0]]), TypeError, 'one entry per hour');
  assert.throws(() => createWeatherTable(forecast, { holidays: [{ date: '25/12/2026', name: 'x' }] }), TypeError);
});

test('only outdoor stops in a rainy hour break the rain rule', () => {
  const stops = [
    { placeId: 'f01', itemIds: ['f01-m1'], startAt: hour(9), endAt: '2026-12-11T09:45:00+07:00' },
    { placeId: 'f03', itemIds: ['f03-m1'], startAt: '2026-12-11T10:15:00+07:00', endAt: '2026-12-11T10:45:00+07:00' },
    { placeId: 'f03', itemIds: ['f03-m1'], startAt: '2026-12-11T07:15:00+07:00', endAt: '2026-12-11T07:45:00+07:00' },
    { placeId: 'f03', itemIds: ['f03-m1'], startAt: '2026-12-11T11:30:00+07:00', endAt: '2026-12-11T12:30:00+07:00' }
  ];
  const result = rainIssues({ stops, data, weather });
  assert.deepEqual(result.issues.map((issue) => [issue.rule, issue.stopIndex]), [['rain', 1]], 'f01 is indoor; f03 is outdoor');
  assert.deepEqual(result.unknownStopIndexes, [3], 'a visit without a forecast is reported, not silently passed');
});
