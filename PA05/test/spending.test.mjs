import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlaceData } from '../src/place-data.mjs';
import { computeSpending, validateBudget } from '../src/spending.mjs';

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const published = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const at = (hour) => ({ startAt: `2026-12-11T${String(hour).padStart(2, '0')}:00:00+07:00`, endAt: `2026-12-11T${String(hour).padStart(2, '0')}:45:00+07:00` });
const museum = { placeId: 'f01', itemIds: ['f01-m1'], ...at(9) };
const cafe = { placeId: 'f02', itemIds: ['f02-m2', 'f02-m3'], ...at(15) };
const individual = (amountVnd) => ({ kind: 'individual', amountVnd });
const group = (totalVnd, memberCapsVnd) => ({ kind: 'group', totalVnd, memberCapsVnd });

test('a stop costs the sum of the chosen menu items; the ticket price is never added again', () => {
  const result = computeSpending({ stops: [museum], data, budget: individual(1_000_000) });
  assert.equal(result.perPersonVnd, 60_000, 'f01 ticket_price_vnd is 60000 and the ticket item f01-m1 is 60000');
  const real = computeSpending({ stops: [{ placeId: 'p001', itemIds: ['p001-m1'], ...at(9) }], data: published, budget: individual(1_000_000) });
  assert.equal(real.perPersonVnd, 60_000, 'War Remnants Museum adult ticket, as in the product owners README');
});

test('several items at one stop are added together, with a per-stop breakdown', () => {
  const result = computeSpending({ stops: [museum, cafe], data, budget: individual(1_000_000) });
  assert.deepEqual(result.perStop, [
    { placeId: 'f01', itemIds: ['f01-m1'], perPersonVnd: 60_000 },
    { placeId: 'f02', itemIds: ['f02-m2', 'f02-m3'], perPersonVnd: 95_000 }
  ]);
  assert.equal(result.perPersonVnd, 155_000);
  assert.equal(result.partySize, 1);
  assert.equal(result.groupTotalVnd, 155_000);
  assert.deepEqual(result.issues, []);
});

test('an individual budget is one amount for one person', () => {
  assert.deepEqual(computeSpending({ stops: [museum], data, budget: individual(60_000) }).issues, []);
  const over = computeSpending({ stops: [museum, cafe], data, budget: individual(100_000) });
  assert.equal(over.perPersonLimitVnd, 100_000);
  assert.deepEqual(over.issues.map((issue) => issue.rule), ['spending']);
});

test('in a group each member must stay within the lowest cap, and the group within its total', () => {
  const ok = computeSpending({ stops: [museum, cafe], data, budget: group(800_000, [300_000, 160_000, 200_000]) });
  assert.equal(ok.partySize, 3);
  assert.equal(ok.perPersonLimitVnd, 160_000);
  assert.equal(ok.groupTotalVnd, 465_000);
  assert.equal(ok.groupTotalLimitVnd, 800_000);
  assert.deepEqual(ok.issues, []);

  const overLowestCap = computeSpending({ stops: [museum, cafe], data, budget: group(800_000, [300_000, 150_000, 200_000]) });
  assert.deepEqual(overLowestCap.issues.map((issue) => issue.rule), ['spending']);
  assert.match(overLowestCap.issues[0].detail, /lowest/);

  const overTotal = computeSpending({ stops: [museum, cafe], data, budget: group(400_000, [300_000, 300_000, 300_000]) });
  assert.deepEqual(overTotal.issues.map((issue) => issue.rule), ['spending']);
  assert.match(overTotal.issues[0].detail, /group total/);
});

test('an unknown place, an invented item, or an item from another place is refused', () => {
  const invented = computeSpending({ stops: [{ ...museum, itemIds: ['f01-m9'] }], data, budget: individual(1_000_000) });
  assert.deepEqual(invented.issues.map((issue) => [issue.rule, issue.stopIndex]), [['place-or-item-exists', 0]]);
  assert.equal(invented.perPersonVnd, null, 'no total is reported for a schedule with unknown items');

  const borrowed = computeSpending({ stops: [{ ...museum, itemIds: ['f03-m1'] }], data, budget: individual(1_000_000) });
  assert.deepEqual(borrowed.issues.map((issue) => issue.rule), ['place-or-item-exists'], 'a free item of another place cannot replace the ticket');

  const unknownPlace = computeSpending({ stops: [cafe, { ...museum, placeId: 'invented-place' }], data, budget: individual(1_000_000) });
  assert.deepEqual(unknownPlace.issues.map((issue) => [issue.rule, issue.stopIndex]), [['place-or-item-exists', 1]]);
});

test('budgets are validated; names and emails have no place in them', () => {
  assert.equal(validateBudget(individual(1_000_000)).ok, true);
  assert.equal(validateBudget(group(4_000_000, [1_000_000, 800_000])).ok, true);
  assert.equal(validateBudget(individual(-1)).ok, false);
  assert.equal(validateBudget(individual(1.5)).ok, false);
  assert.equal(validateBudget(group(4_000_000, [])).ok, false);
  assert.equal(validateBudget(group(4_000_000, [1_000_000, null])).ok, false);
  assert.equal(validateBudget({ kind: 'group', totalVnd: 1, memberCapsVnd: [1], members: [{ name: 'Linh', email: 'x@y' }] }).ok, false);
  assert.equal(validateBudget({ kind: 'shared', amountVnd: 1 }).ok, false);
  assert.throws(() => computeSpending({ stops: [museum], data, budget: individual(-1) }), TypeError);
});

test('an amount beyond a safe integer is refused, not silently accepted as "an integer"', () => {
  // 99_999_999_999_999_999_999 has no fractional part as a double (every
  // double past 2^53 is "integer-valued"), so Number.isInteger alone passes
  // it: a live probe on our own deployment got 201 for a group with this as
  // its totalCapVnd. The budget must stay inside Number.isSafeInteger.
  const unsafe = 99_999_999_999_999_999_999;
  assert.equal(Number.isInteger(unsafe), true, 'the double itself has no fraction');
  assert.equal(Number.isSafeInteger(unsafe), false, 'but it is not a safe integer');
  assert.equal(validateBudget(individual(unsafe)).ok, false);
  assert.equal(validateBudget(group(unsafe, [1_000_000])).ok, false);
  assert.equal(validateBudget(group(4_000_000, [1_000_000, unsafe])).ok, false);
  // A merely large but safe and realistic amount still works.
  assert.equal(validateBudget(individual(500_000_000_000)).ok, true);
});
