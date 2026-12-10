import assert from 'node:assert/strict';
import test from 'node:test';
import { INTERESTS } from '../src/profiles.mjs';
import { buildPlanRequest, FORM_INTERESTS, tripDates } from '../public/trip-request-form.mjs';

// The browser's trip request form (POST /plans, contract C11).

const fields = { startDate: '2026-12-18', days: '2', dayStart: '08:00', dayEnd: '21:00', interests: ['view', 'cafe'], party: 'group', budgetVnd: '' };

test('the form offers the seventeen interests of the published data', () => {
  assert.deepEqual([...FORM_INTERESTS].sort(), [...INTERESTS].sort());
});

test('consecutive trip dates cross months and years', () => {
  assert.deepEqual(tripDates('2026-12-31', 3), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(tripDates('2026-02-28', 2), ['2026-02-28', '2026-03-01']);
});

test('a group request carries the trip only: the caps come from the group', () => {
  assert.deepEqual(buildPlanRequest(fields), {
    ok: true,
    body: { party: 'group', request: { dates: ['2026-12-18', '2026-12-19'], dayStart: '08:00', dayEnd: '21:00', interests: ['view', 'cafe'] } }
  });
});

test('a solo request carries a whole, non-negative budget in VND', () => {
  assert.deepEqual(buildPlanRequest({ ...fields, days: '1', party: 'solo', budgetVnd: '750000', interests: [] }), {
    ok: true,
    body: { party: 'solo', budgetVnd: 750_000, request: { dates: ['2026-12-18'], dayStart: '08:00', dayEnd: '21:00' } }
  });
  for (const budgetVnd of ['', '-1', '12.5', 'abc']) {
    const result = buildPlanRequest({ ...fields, party: 'solo', budgetVnd });
    assert.equal(result.ok, false, budgetVnd);
    assert.match(result.error, /budget/i);
  }
});

test('the form refuses a bad date, more than three days, or a day that ends before it starts', () => {
  assert.equal(buildPlanRequest({ ...fields, startDate: '' }).ok, false);
  assert.equal(buildPlanRequest({ ...fields, startDate: '2026-02-30' }).ok, false);
  assert.equal(buildPlanRequest({ ...fields, days: '4' }).ok, false);
  assert.equal(buildPlanRequest({ ...fields, days: '0' }).ok, false);
  assert.equal(buildPlanRequest({ ...fields, dayStart: '18:00', dayEnd: '09:00' }).ok, false);
  assert.equal(buildPlanRequest({ ...fields, interests: ['karaoke'] }).ok, false);
  assert.equal(buildPlanRequest({ ...fields, party: 'everyone' }).ok, false);
});
