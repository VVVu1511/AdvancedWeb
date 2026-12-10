import { validatePlanForSave } from './plan-validator.mjs';

// Contract C10 (version 3). The agent's validate_plan tool, the agent command
// and Save all run the backend validator, validatePlanForSave in
// src/plan-validator.mjs. This binds the published data, the weather table and
// the trip's start place to it, so the agent checks a plan the same way Save
// does. The budget always comes from the caller (the session), never from the
// plan.
export function createPlanValidator({ data, weather = null, start = null, validate = validatePlanForSave } = {}) {
  if (!data || typeof data.place !== 'function') throw new TypeError('Published place data is required.');
  return ({ plan, budget }) => validate({ plan: { stops: plan?.stops }, data, weather, budget, start: start ?? undefined });
}
