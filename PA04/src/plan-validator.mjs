import { validatePlanShape, RULES } from './plan-schema.mjs';
import { computeSpending } from './spending.mjs';
import { isOpenThroughout, parseInstant } from './vn-time.mjs';
import { rainIssues } from './weather.mjs';

function groupBudget(group) { return group?.members?.length && Number.isInteger(group.totalCapVnd) && !group.members.some((member) => !Number.isInteger(member.spendingCapVnd)) ? { kind: 'group', totalVnd: group.totalCapVnd, memberCapsVnd: group.members.map((member) => member.spendingCapVnd) } : null; }
export function validatePlanForSave({ plan, catalog, data = catalog?.data, weather, budget, group, start }) {
  const shape = validatePlanShape(plan); if (!shape.ok) return shape.issues;
  const effectiveBudget = budget ?? groupBudget(group); if (!effectiveBudget) return [{ rule: RULES.SPENDING, detail: 'A valid individual or group budget is required.' }];
  const issues = [];
  for (const [index, stop] of plan.stops.entries()) { const place = data?.place(stop.placeId); if (place && data.isEligible(stop.placeId) && !isOpenThroughout(place.opening_hours, stop.startAt, stop.endAt)) issues.push({ rule: RULES.OPENING_HOURS, detail: `Stop ${index + 1} is outside ${place.name}'s opening hours.` }); }
  for (let index = 1; index < plan.stops.length; index += 1) { const previous = plan.stops[index - 1]; const current = plan.stops[index]; const travel = data.travelMinutes(previous.placeId, current.placeId); const gap = (parseInstant(current.startAt) - parseInstant(previous.endAt)) / 60000; if (!Number.isInteger(travel) || gap < travel) issues.push({ rule: RULES.TRAVEL_GAP, detail: `The gap before stop ${index + 1} is shorter than the required motorbike travel time.` }); }
  if (start?.placeId && plan.stops.length && !Number.isInteger(data.travelMinutes(start.placeId, plan.stops[0].placeId))) issues.push({ rule: RULES.TRAVEL_GAP, detail: 'The starting place cannot reach the first stop.' });
  issues.push(...computeSpending({ stops: plan.stops, data, budget: effectiveBudget }).issues);
  if (weather) issues.push(...rainIssues({ stops: plan.stops, data, weather }).issues);
  return issues;
}
