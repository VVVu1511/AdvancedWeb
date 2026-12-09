import { validatePlanForSave } from '../src/plan-validator.mjs';
import { computeSpending, validateBudget } from '../src/spending.mjs';
import { validatePlanShape, RULES, PLAN_LIMITS } from '../src/plan-schema.mjs';
import { GroupStore } from '../src/groups.mjs';
import { createCatalog, isEligiblePlace } from '../src/catalog.mjs';
import { createWeatherTable, rainIssues } from '../src/weather.mjs';
import { validateTripRequest, dayWindows } from '../src/trip-request.mjs';

// PA#3 typecheck, reusing PA02's convention: JavaScript has no separate
// compiler step, so this asserts the public module boundary that every other
// module (validator, tools, confirmation API, CLI) depends on. If any export
// changes shape, this fails instead of silently producing a broken build.
// Runs from PA03/.

if (typeof validatePlanForSave !== 'function') throw new Error('plan-validator.mjs does not export validatePlanForSave.');
if (typeof computeSpending !== 'function' || typeof validateBudget !== 'function') {
  throw new Error('spending.mjs public exports changed.');
}
if (typeof validatePlanShape !== 'function') throw new Error('plan-schema.mjs does not export validatePlanShape.');
if (!RULES || typeof RULES.SPENDING !== 'string' || typeof RULES.RAIN !== 'string') {
  throw new Error('plan-schema.mjs rule names changed.');
}
if (typeof GroupStore !== 'function') throw new Error('groups.mjs does not export GroupStore.');
if (typeof createCatalog !== 'function' || typeof isEligiblePlace !== 'function') {
  throw new Error('catalog.mjs public exports changed.');
}
if (typeof PLAN_LIMITS.maxStops !== 'number' || typeof PLAN_LIMITS.maxItemsPerStop !== 'number') {
  throw new Error('plan-schema.mjs plan limits changed.');
}
if (typeof createWeatherTable !== 'function' || typeof rainIssues !== 'function') {
  throw new Error('weather.mjs public exports changed.');
}
if (typeof validateTripRequest !== 'function' || typeof dayWindows !== 'function') {
  throw new Error('trip-request.mjs public exports changed.');
}
console.log('API boundary check passed. JavaScript has no separate compiler type-check step.');
