import { RULES } from './plan-schema.mjs';
import { validateBudget } from './spending.mjs';
import { VIETNAM_OFFSET_MINUTES, WEEKDAYS, parseClock, parseInstant } from './vn-time.mjs';

// What a member asks the planner for (docs/contracts.md, contract C8):
//
//   { dates: ['YYYY-MM-DD', ...1-3], dayStart: 'HH:MM', dayEnd: 'HH:MM',
//     budget: { kind: 'individual', amountVnd } | { kind: 'group', totalVnd, memberCapsVnd },
//     interests?: [string], start?: { placeId }, asOf?: 'YYYY-MM-DD' }
//
// Dates and clock times are local Vietnam time. The request is strict: user,
// group and member identity are never read from it. The server takes the
// user from the session and the group from the route (contract C7).
//
// The start place is optional; when given, it must be a place in the travel
// matrix, and each day starts there at dayStart (travel-eval: startingPoint).
// asOf is the planning day, which decides the 7-day forecast window; the
// server sets it from its clock, the agent command from the eval request.

export const TRIP_LIMITS = Object.freeze({ maxDays: 3, maxInterests: 10, maxInterestLength: 40 });

const requestKeys = new Set(['dates', 'dayStart', 'dayEnd', 'budget', 'interests', 'start', 'asOf']);
const startKeys = new Set(['placeId']);
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const minuteMs = 60_000;
const lastDayEnd = 24 * 60;

function isPlainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }

function dateToUtcMs(value) {
  const match = typeof value === 'string' ? datePattern.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const back = new Date(ms);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day ? ms : null;
}

export function validateTripRequest(request, { data } = {}) {
  const issues = [];
  const add = (path, detail) => issues.push({ rule: RULES.SCHEMA, path, detail });
  if (!isPlainObject(request)) {
    add('$', 'A trip request must be an object.');
    return { ok: false, issues };
  }
  for (const key of Object.keys(request)) {
    if (!requestKeys.has(key)) add(`$.${key}`, `Unknown field ${key}. Who is asking comes from the session, never from the request.`);
  }

  const { dates } = request;
  if (!Array.isArray(dates) || dates.length < 1 || dates.length > TRIP_LIMITS.maxDays) {
    add('$.dates', `dates must list 1 to ${TRIP_LIMITS.maxDays} days.`);
  } else {
    let previous = null;
    for (const [index, date] of dates.entries()) {
      const ms = dateToUtcMs(date);
      if (ms === null) add(`$.dates[${index}]`, 'Each date must be a real YYYY-MM-DD day.');
      else if (previous !== null && ms <= previous) add(`$.dates[${index}]`, 'Dates must be unique and in order.');
      if (ms !== null) previous = ms;
    }
  }

  if (request.asOf !== undefined) {
    const asOf = dateToUtcMs(request.asOf);
    const first = Array.isArray(dates) ? dateToUtcMs(dates[0]) : null;
    if (asOf === null) add('$.asOf', 'asOf must be a real YYYY-MM-DD day.');
    else if (first !== null && asOf > first) add('$.asOf', 'asOf, the planning day, cannot come after the first trip date.');
  }

  const dayStart = parseClock(request.dayStart);
  const dayEnd = parseClock(request.dayEnd);
  if (dayStart === null || dayStart >= lastDayEnd) add('$.dayStart', 'dayStart must be HH:MM before 24:00.');
  if (dayEnd === null || dayEnd > lastDayEnd) add('$.dayEnd', 'dayEnd must be HH:MM, at most 24:00.');
  else if (dayStart !== null && dayEnd <= dayStart) add('$.dayEnd', 'dayEnd must be after dayStart.');

  if (!validateBudget(request.budget).ok) add('$.budget', validateBudget(request.budget).issues.map((issue) => issue.detail).join(' '));

  if (request.interests !== undefined) {
    if (!Array.isArray(request.interests) || request.interests.length > TRIP_LIMITS.maxInterests) {
      add('$.interests', `interests must be a list of at most ${TRIP_LIMITS.maxInterests} strings.`);
    } else {
      for (const [index, interest] of request.interests.entries()) {
        if (typeof interest !== 'string' || interest.trim() === '' || interest.length > TRIP_LIMITS.maxInterestLength) {
          add(`$.interests[${index}]`, `Each interest must be 1 to ${TRIP_LIMITS.maxInterestLength} characters.`);
        }
      }
    }
  }

  if (request.start !== undefined) {
    if (!isPlainObject(request.start)) add('$.start', 'start must be an object with a placeId.');
    else {
      for (const key of Object.keys(request.start)) if (!startKeys.has(key)) add(`$.start.${key}`, `Unknown field ${key}.`);
      const { placeId } = request.start;
      if (typeof placeId !== 'string' || placeId === '' || (data && !data.place(placeId))) {
        add('$.start.placeId', 'start.placeId must be a known place.');
      }
    }
  }
  return { ok: issues.length === 0, issues };
}

function vietnamIso(ms) {
  const local = new Date(ms + VIETNAM_OFFSET_MINUTES * minuteMs).toISOString().slice(0, 19);
  return `${local}+07:00`;
}

// The window the planner may fill on each day, as absolute instants. The
// windows do not depend on the interests, so the request is checked without
// them: an eval group may hold more than the ten one user chooses.
export function dayWindows(request) {
  const check = validateTripRequest({ ...request, interests: undefined });
  if (!check.ok) throw new TypeError(check.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '));
  const dayStart = parseClock(request.dayStart);
  const dayEnd = parseClock(request.dayEnd);
  return request.dates.map((date) => {
    const midnight = dateToUtcMs(date) - VIETNAM_OFFSET_MINUTES * minuteMs;
    return {
      date,
      weekday: WEEKDAYS[new Date(dateToUtcMs(date)).getUTCDay()],
      startAt: vietnamIso(midnight + dayStart * minuteMs),
      endAt: vietnamIso(midnight + dayEnd * minuteMs)
    };
  });
}

// The trip-window rule: every stop lies inside one day of the trip, between
// its day start and day end. The agent repairs it and Save refuses it, so a
// schedule never drifts to another day or into the night.
export function tripWindowIssues({ stops }, request) {
  const windows = dayWindows(request).map((day) => ({ ...day, start: parseInstant(day.startAt), end: parseInstant(day.endAt) }));
  const issues = [];
  for (const [stopIndex, stop] of (stops ?? []).entries()) {
    const start = parseInstant(stop?.startAt);
    const end = parseInstant(stop?.endAt);
    if (start === null || end === null) continue;
    if (windows.some((day) => start >= day.start && end <= day.end)) continue;
    const allowed = windows.map((day) => `${day.date} ${request.dayStart}-${request.dayEnd}`).join(', ');
    issues.push({ rule: RULES.TRIP_WINDOW, stopIndex, detail: `Stop ${stopIndex + 1} is outside the trip. Schedule it within ${allowed} (Vietnam time).` });
  }
  return issues;
}

// The local Vietnam date of an instant, YYYY-MM-DD.
function localDate(ms) {
  return new Date(ms + VIETNAM_OFFSET_MINUTES * minuteMs).toISOString().slice(0, 10);
}

// The eval's TRAVEL_TIME rule for the first stop of each day: the trip leaves
// the start place at dayStart, so the first stop of a date may begin only
// after the motorbike ride from there. Stops between two places are the
// backend validator's travel-gap rule.
export function startTravelIssues({ stops }, request, data) {
  const startId = request.start?.placeId;
  if (!startId) return [];
  const windows = new Map(dayWindows(request).map((day) => [day.date, parseInstant(day.startAt)]));
  const firstOfDay = new Map();
  for (const [stopIndex, stop] of (stops ?? []).entries()) {
    const start = parseInstant(stop?.startAt);
    if (start === null) continue;
    const date = localDate(start);
    if (!windows.has(date)) continue;
    const first = firstOfDay.get(date);
    if (!first || start < first.start) firstOfDay.set(date, { stopIndex, start, placeId: stop.placeId });
  }
  const issues = [];
  for (const [date, first] of firstOfDay) {
    const need = data.travelMinutes(startId, first.placeId);
    const gap = (first.start - windows.get(date)) / minuteMs;
    if (!Number.isInteger(need)) {
      issues.push({ rule: RULES.TRAVEL_GAP, stopIndex: first.stopIndex, detail: `Stop ${first.stopIndex + 1} cannot be reached from the start place.` });
    } else if (gap < need) {
      issues.push({ rule: RULES.TRAVEL_GAP, stopIndex: first.stopIndex, detail: `Stop ${first.stopIndex + 1} is the first of ${date}: the ride from the start place takes ${need} min, but the day starts only ${gap} min before it.` });
    }
  }
  return issues.sort((first, second) => first.stopIndex - second.stopIndex);
}

// The eval's EMPTY_DAY rule: every trip date has at least one stop.
export function emptyDayIssues({ stops }, request) {
  const used = new Set((stops ?? []).map((stop) => parseInstant(stop?.startAt)).filter((ms) => ms !== null).map(localDate));
  return request.dates
    .filter((date) => !used.has(date))
    .map((date) => ({ rule: RULES.EMPTY_DAY, date, detail: `${date} has no stop. Every day of the trip needs at least one.` }));
}

// The rules a schedule must meet for its own trip request, on top of the
// backend validator: the trip window, the ride from the start place and no
// empty day. The agent, validate_plan and Save all run them.
export function requestIssues(plan, request, data) {
  return [...tripWindowIssues(plan, request), ...startTravelIssues(plan, request, data), ...emptyDayIssues(plan, request)];
}
