import { validatePlanForSave } from './plan-validator.mjs';
import { RULES } from './plan-schema.mjs';
import { requestIssues } from './trip-request.mjs';

// The validator of one trip (contract C10): the backend validator that Save
// runs, bound to the published data, the weather and the trip's start place.
// Given the trip request, it also runs the request rules (trip window, ride
// from the start place, empty day) once the schedule has the right shape.
// The agent's validate_plan tool and the agent command use it, so the agent
// is held to exactly the rules Save applies. The budget always comes from the
// caller (the session), never from the plan.
export function createPlanValidator({ data, weather = null, start = null, request = null, validate = validatePlanForSave } = {}) {
  if (!data || typeof data.place !== 'function') throw new TypeError('Published place data is required.');
  const startPlace = start ?? request?.start ?? null;
  return ({ plan, budget }) => {
    const issues = validate({ plan: { stops: plan?.stops }, data, weather, budget, start: startPlace ?? undefined });
    if (!request || issues.some((issue) => issue.rule === RULES.SCHEMA)) return issues;
    return [...issues, ...requestIssues({ stops: plan.stops }, request, data)];
  };
}
