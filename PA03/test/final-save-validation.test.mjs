import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlaceData } from '../src/place-data.mjs';
import { validatePlanForSave } from '../src/plan-validator.mjs';
import { createWeatherTable } from '../src/weather.mjs';
const data = await loadPlaceData(fileURLToPath(new URL('../atp-data-export/', import.meta.url)));
const fixtureData = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const museum = { placeId: 'p001', itemIds: ['p001-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:00:00+07:00' };
test('published ticket costs 60000 once and individual budgets are accepted', () => assert.deepEqual(validatePlanForSave({ plan: { stops: [museum] }, data, budget: { kind: 'individual', amountVnd: 60000 } }), []));
test('singular itemId is refused by the schedule contract', () => { const singular = { ...museum, itemId: 'p001-m1' }; delete singular.itemIds; assert.equal(validatePlanForSave({ plan: { stops: [singular] }, data, budget: { kind: 'individual', amountVnd: 60000 } })[0].rule, 'schema'); });
test('visits crossing a rainy hour are rejected for outdoor places', () => { const weather = createWeatherTable([{ hour: '2026-12-11T08:00:00+07:00', rainProbability: 0.1 }, { hour: '2026-12-11T09:00:00+07:00', rainProbability: 0.9 }]); const outdoor = { placeId: 'p009', itemIds: ['p009-m1'], startAt: '2026-12-11T08:30:00+07:00', endAt: '2026-12-11T09:45:00+07:00' }; assert.ok(validatePlanForSave({ plan: { stops: [outdoor] }, data, budget: { kind: 'individual', amountVnd: 1_000_000 }, weather }).some((issue) => issue.rule === 'rain')); });

// V4 — direct-request validator tests (fixture data atp-mini)

test('a closed place is rejected by the opening-hours rule', () => {
  // f01 Fixture Museum is closed on Monday (opening_hours.mon = [])
  // 2026-12-14 is a Monday
  const closedMonday = { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-14T09:00:00+07:00', endAt: '2026-12-14T10:00:00+07:00' };
  const issues = validatePlanForSave({ plan: { stops: [closedMonday] }, data: fixtureData, budget: { kind: 'individual', amountVnd: 1_000_000 } });
  assert.ok(issues.some((issue) => issue.rule === 'opening-hours'), `Expected opening-hours issue, got: ${JSON.stringify(issues)}`);
});

test('an over-lowest-cap member is rejected by the spending rule', () => {
  // f01 ticket costs 60000 per person; group lowest cap is 50000
  const overCap = { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:00:00+07:00' };
  const issues = validatePlanForSave({
    plan: { stops: [overCap] },
    data: fixtureData,
    budget: { kind: 'group', totalVnd: 200_000, memberCapsVnd: [100_000, 50_000] }
  });
  assert.ok(issues.some((issue) => issue.rule === 'spending'), `Expected spending issue, got: ${JSON.stringify(issues)}`);
});

test('a short travel gap is rejected by the travel-gap rule', () => {
  // f01→f02 travel is 9 minutes; gap of 5 minutes is too short
  // 2026-12-11 is Friday: f01 open 07:30-17:30, f02 open 06:00-11:00
  const first = { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T08:00:00+07:00', endAt: '2026-12-11T08:45:00+07:00' };
  const second = { placeId: 'f02', itemIds: ['f02-m1'], startAt: '2026-12-11T08:50:00+07:00', endAt: '2026-12-11T09:50:00+07:00' };
  const issues = validatePlanForSave({ plan: { stops: [first, second] }, data: fixtureData, budget: { kind: 'individual', amountVnd: 1_000_000 } });
  assert.ok(issues.some((issue) => issue.rule === 'travel-gap'), `Expected travel-gap issue, got: ${JSON.stringify(issues)}`);
});

test('an invented place is rejected by the place-or-item-exists rule', () => {
  const invented = { placeId: 'invented-place', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:00:00+07:00' };
  const issues = validatePlanForSave({ plan: { stops: [invented] }, data: fixtureData, budget: { kind: 'individual', amountVnd: 1_000_000 } });
  assert.ok(issues.some((issue) => issue.rule === 'place-or-item-exists'), `Expected place-or-item-exists issue, got: ${JSON.stringify(issues)}`);
});

test('an item from another place is rejected by the place-or-item-exists rule', () => {
  // f03-m1 belongs to f03 (Park), not f01 (Museum)
  const borrowed = { placeId: 'f01', itemIds: ['f03-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:00:00+07:00' };
  const issues = validatePlanForSave({ plan: { stops: [borrowed] }, data: fixtureData, budget: { kind: 'individual', amountVnd: 1_000_000 } });
  assert.ok(issues.some((issue) => issue.rule === 'place-or-item-exists'), `Expected place-or-item-exists issue, got: ${JSON.stringify(issues)}`);
});

// VU-10: travel time from starting point to first stop

test('a start place that cannot reach the first stop is rejected by the travel-gap rule', () => {
  // start.placeId is valid schema-wise but not in the travel matrix, so travelMinutes returns null
  const first = { placeId: 'f01', itemIds: ['f01-m1'], startAt: '2026-12-11T09:00:00+07:00', endAt: '2026-12-11T10:00:00+07:00' };
  const issues = validatePlanForSave({
    plan: { stops: [first] },
    data: fixtureData,
    budget: { kind: 'individual', amountVnd: 1_000_000 },
    start: { placeId: 'invented-start' }
  });
  assert.ok(issues.some((issue) => issue.rule === 'travel-gap'), `Expected travel-gap issue, got: ${JSON.stringify(issues)}`);
});
