import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPlaceData } from '../src/place-data.mjs';
import { createPlanValidator } from '../src/plan-validation.mjs';
import { createWeatherTable } from '../src/weather.mjs';

// Contract C10: the agent's validate_plan tool and the agent command run the
// same backend validator as Save, bound to the data, the weather and the start.

const data = await loadPlaceData(fileURLToPath(new URL('./fixtures/atp-mini/', import.meta.url)));
const budget = { kind: 'individual', amountVnd: 2_000_000 };
const outdoorStop = { placeId: 'f03', itemIds: ['f03-m1'], startAt: '2026-12-11T15:00:00+07:00', endAt: '2026-12-11T16:00:00+07:00' };
const rainyAfternoon = createWeatherTable([
  { hour: '2026-12-11T15:00:00+07:00', rainProbability: 0.9 },
  { hour: '2026-12-11T16:00:00+07:00', rainProbability: 0.9 }
]);

test('the validator is the backend validator: an outdoor stop in rain breaks the rain rule', () => {
  const validatePlan = createPlanValidator({ data, weather: rainyAfternoon });
  const issues = validatePlan({ plan: { stops: [outdoorStop] }, budget, userId: 'u1', groupId: null });
  assert.deepEqual(issues.map((issue) => issue.rule), ['rain']);
});

test('without a forecast the same stop passes', () => {
  const validatePlan = createPlanValidator({ data, weather: createWeatherTable([]) });
  assert.deepEqual(validatePlan({ plan: { stops: [outdoorStop] }, budget }), []);
});

test('the budget comes from the caller and the start from the trip, never from the plan', () => {
  const calls = [];
  const validatePlan = createPlanValidator({ data, weather: rainyAfternoon, start: { placeId: 'f05' }, validate: (args) => { calls.push(args); return []; } });
  validatePlan({ plan: { stops: [outdoorStop], budget: { kind: 'individual', amountVnd: 1e12 } }, budget, userId: 'u1', groupId: 'g1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data, data);
  assert.equal(calls[0].weather, rainyAfternoon);
  assert.deepEqual(calls[0].budget, budget);
  assert.deepEqual(calls[0].start, { placeId: 'f05' });
});

test('a validator needs the place data', () => {
  assert.throws(() => createPlanValidator({ weather: rainyAfternoon }), TypeError);
});

test('given the trip request, the validator also checks the trip window, the ride from the start and empty days', () => {
  const trip = { dates: ['2026-12-11', '2026-12-12'], dayStart: '15:00', dayEnd: '20:00', budget, start: { placeId: 'f05' } };
  const validatePlan = createPlanValidator({ data, weather: createWeatherTable([]), request: trip });
  // f05 → f03 is 15 minutes, but the stop starts at 15:00 sharp; 12/12 has no stop.
  const issues = validatePlan({ plan: { stops: [outdoorStop] }, budget });
  assert.deepEqual(issues.map((issue) => issue.rule).sort(), ['empty-day', 'travel-gap']);
  assert.deepEqual(createPlanValidator({ data, request: trip })({ plan: { stops: [{ ...outdoorStop, placeId: 7 }] }, budget }).map((issue) => issue.rule), ['schema'], 'a schedule with the wrong shape stops at the schema');
});
