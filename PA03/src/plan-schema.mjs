import { parseInstant } from './vn-time.mjs';

// One schedule shape for the whole system (docs/contracts.md, contract C3):
//
//   { stops: [{ placeId, itemIds: [itemId, ...], startAt, endAt }] }
//
// It is checked on the model's output before the validator sees it, on a
// manual edit, and on the exact body of Save. The check is strict: an unknown
// field is an error, never silently dropped, so a total or a user id written
// by the model cannot reach code that might trust it.

export const RULES = Object.freeze({
  PLACE_OR_ITEM_EXISTS: 'place-or-item-exists',
  OPENING_HOURS: 'opening-hours',
  TRAVEL_GAP: 'travel-gap',
  SPENDING: 'spending',
  RAIN: 'rain',
  SCHEMA: 'schema',
  SELECTION: 'selection',
  TRIP_WINDOW: 'trip-window',
  EMPTY_DAY: 'empty-day',
  LIMIT_WARNING: 'limit-warning'
});

export const PLAN_LIMITS = Object.freeze({ maxStops: 30, maxItemsPerStop: 8, maxIdLength: 64 });

const planKeys = new Set(['stops']);
const stopKeys = new Set(['placeId', 'itemIds', 'startAt', 'endAt']);

function isPlainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function isId(value) { return typeof value === 'string' && value.length > 0 && value.length <= PLAN_LIMITS.maxIdLength; }

export function validatePlanShape(plan) {
  const issues = [];
  const add = (path, detail) => issues.push({ rule: RULES.SCHEMA, path, detail });

  if (!isPlainObject(plan)) {
    add('$', 'A schedule must be an object with a stops array.');
    return { ok: false, issues };
  }
  for (const key of Object.keys(plan)) if (!planKeys.has(key)) add(`$.${key}`, `Unknown field ${key}.`);
  const { stops } = plan;
  if (!Array.isArray(stops) || stops.length < 1 || stops.length > PLAN_LIMITS.maxStops) {
    add('$.stops', `stops must contain 1 to ${PLAN_LIMITS.maxStops} stops.`);
    return { ok: false, issues };
  }

  let previousStart = null;
  for (const [index, stop] of stops.entries()) {
    const path = `$.stops[${index}]`;
    if (!isPlainObject(stop)) {
      add(path, 'A stop must be an object.');
      continue;
    }
    for (const key of Object.keys(stop)) {
      if (!stopKeys.has(key)) add(`${path}.${key}`, key === 'itemId' ? 'Use itemIds, an array of menu item ids.' : `Unknown field ${key}.`);
    }
    if (!isId(stop.placeId)) add(`${path}.placeId`, 'placeId must be a non-empty place id.');
    const { itemIds } = stop;
    if (
      !Array.isArray(itemIds)
      || itemIds.length < 1
      || itemIds.length > PLAN_LIMITS.maxItemsPerStop
      || !itemIds.every(isId)
      || new Set(itemIds).size !== itemIds.length
    ) {
      add(`${path}.itemIds`, `itemIds must list 1 to ${PLAN_LIMITS.maxItemsPerStop} distinct menu item ids.`);
    }
    const start = parseInstant(stop.startAt);
    const end = parseInstant(stop.endAt);
    if (start === null) add(`${path}.startAt`, 'startAt must be an ISO 8601 time with an offset, such as 2026-12-12T09:00:00+07:00.');
    if (end === null) add(`${path}.endAt`, 'endAt must be an ISO 8601 time with an offset, such as 2026-12-12T10:00:00+07:00.');
    if (start !== null && end !== null && end <= start) add(`${path}.endAt`, 'endAt must be after startAt.');
    if (start !== null) {
      if (previousStart !== null && start <= previousStart) add(`${path}.startAt`, 'Stops must be in chronological order.');
      previousStart = start;
    }
  }
  return { ok: issues.length === 0, issues };
}
