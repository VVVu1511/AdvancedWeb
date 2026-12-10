import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAN_LIMITS, RULES, validatePlanShape } from '../src/plan-schema.mjs';

const stop = (overrides = {}) => ({
  placeId: 'f01',
  itemIds: ['f01-m1'],
  startAt: '2026-12-11T09:00:00+07:00',
  endAt: '2026-12-11T10:30:00+07:00',
  ...overrides
});
const second = stop({ placeId: 'f02', itemIds: ['f02-m1', 'f02-m3'], startAt: '2026-12-11T14:00:00+07:00', endAt: '2026-12-11T15:00:00+07:00' });

function rejected(plan, pathFragment) {
  const result = validatePlanShape(plan);
  assert.equal(result.ok, false);
  assert.ok(result.issues.length > 0);
  assert.ok(result.issues.every((issue) => issue.rule === RULES.SCHEMA));
  if (pathFragment) assert.ok(result.issues.some((issue) => issue.path.includes(pathFragment)), `expected an issue at ${pathFragment}: ${JSON.stringify(result.issues)}`);
}

test('the rule names are fixed and shared by the validator, tools and API', () => {
  assert.deepEqual(Object.values(RULES).sort(), ['empty-day', 'limit-warning', 'opening-hours', 'place-or-item-exists', 'rain', 'schema', 'selection', 'spending', 'travel-gap', 'trip-window']);
  assert.equal(Object.isFrozen(RULES), true);
  assert.equal(PLAN_LIMITS.maxStops, 30);
  assert.equal(PLAN_LIMITS.maxItemsPerStop, 8);
});

test('a well-formed schedule passes', () => {
  assert.deepEqual(validatePlanShape({ stops: [stop(), second] }), { ok: true, issues: [] });
});

test('money or any other unknown field from the model is rejected, not ignored', () => {
  rejected({ stops: [stop()], totalCostVnd: 60000 }, 'totalCostVnd');
  rejected({ stops: [stop({ costVnd: 60000 })] }, 'costVnd');
  rejected({ stops: [stop({ userId: 'someone-else' })] }, 'userId');
});

test('every stop needs a place and one to eight distinct menu items', () => {
  rejected({ stops: [stop({ placeId: '' })] }, 'placeId');
  rejected({ stops: [stop({ itemIds: [] })] }, 'itemIds');
  rejected({ stops: [stop({ itemIds: ['f02-m1', 'f02-m1'] })] }, 'itemIds');
  rejected({ stops: [stop({ itemIds: Array.from({ length: 9 }, (_, index) => `f02-m${index}`) })] }, 'itemIds');
  rejected({ stops: [stop({ itemIds: [7] })] }, 'itemIds');
  const singular = { ...stop(), itemId: 'f01-m1' };
  delete singular.itemIds;
  rejected({ stops: [singular] }, 'itemId');
});

test('times must be ISO instants with an offset, end after start, in chronological order', () => {
  rejected({ stops: [stop({ startAt: '2026-12-11T09:00:00' })] }, 'startAt');
  rejected({ stops: [stop({ endAt: 'tomorrow' })] }, 'endAt');
  rejected({ stops: [stop({ endAt: '2026-12-11T09:00:00+07:00' })] }, 'endAt');
  rejected({ stops: [second, stop()] }, 'stops[1]');
});

test('the plan must be an object with one to thirty stops', () => {
  rejected(null);
  rejected([stop()]);
  rejected({});
  rejected({ stops: [] }, 'stops');
  rejected({ stops: Array.from({ length: 31 }, (_, index) => stop({
    startAt: new Date(Date.UTC(2026, 11, 11, 0, index * 10)).toISOString(),
    endAt: new Date(Date.UTC(2026, 11, 11, 0, index * 10 + 5)).toISOString()
  })) }, 'stops');
  rejected({ stops: [null] }, 'stops[0]');
});
