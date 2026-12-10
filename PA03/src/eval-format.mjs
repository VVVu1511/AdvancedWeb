import { INTERESTS } from './profiles.mjs';
import { validateTripRequest } from './trip-request.mjs';
import { formatVietnamInstant, parseInstant } from './vn-time.mjs';
import { createWeatherTable } from './weather.mjs';

// The lecturer's formats (travel-eval/README.md) and ours (docs/contracts.md,
// contract C5). The agent works in our formats: a trip request (C8), a party
// of member labels, stops with Vietnam-time instants (C3) and a weather table
// (C9). This module is the only place that converts:
//
//   eval request line → { id, request, party: [{ label, interests }] }
//   eval stop  { date, place, start: 'HH:MM', end: 'HH:MM', items: [{ item }] }
//     ⇄ our stop { placeId, itemIds, startAt, endAt }
//   eval weather { days: { date: { holiday, rain: [24 percents] } } } → weather table
//
// The tools take and return eval stops, so the tool log has the structure the
// eval checks. Every member takes each item of a stop once, so items carry no
// qty and no for: spending is the same for every member (contract C2).

export const INDIVIDUAL_MEMBER = 'me';
export const FORECAST_DAYS = 7;

const dayMs = 24 * 60 * 60_000;
const minuteMs = 60_000;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const labelPattern = /^[A-Za-z0-9_-]{1,32}$/;
const interestSet = new Set(INTERESTS);
const stopKeys = new Set(['date', 'place', 'start', 'end', 'items']);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isMoney = (value) => Number.isSafeInteger(value) && value >= 0;

function dayNumber(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value ? null : ms / dayMs;
}

// Minutes after midnight for 'HH:MM', 00:00 to 24:00; null otherwise.
function clockMinutes(value) {
  if (value === '24:00') return 24 * 60;
  const match = typeof value === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// asOf is day 1 of the forecast, so asOf + 6 is the last day it covers.
export function inForecast(asOf, date) {
  const offset = dayNumber(date) - dayNumber(asOf);
  return Number.isInteger(offset) && offset >= 0 && offset < FORECAST_DAYS;
}

// The instant of a local Vietnam clock time on a date; '24:00' is midnight
// at the end of that date.
export function instantOf(date, clock) {
  const day = dayNumber(date);
  const minutes = clockMinutes(clock);
  if (day === null || minutes === null) throw new TypeError(`${String(date)} ${String(clock)} is not a date and an HH:MM time.`);
  return formatVietnamInstant(day * dayMs - 7 * 60 * minuteMs + minutes * minuteMs);
}

function localParts(instant) {
  const ms = parseInstant(instant);
  if (ms === null) throw new TypeError(`${String(instant)} is not an instant.`);
  const local = formatVietnamInstant(ms);
  return { date: local.slice(0, 10), clock: local.slice(11, 16) };
}

export function toInternalStop({ date, place, start, end, items }) {
  return { placeId: place, itemIds: items.map((entry) => entry.item), startAt: instantOf(date, start), endAt: instantOf(date, end) };
}

export function toEvalStop({ placeId, itemIds, startAt, endAt }) {
  const start = localParts(startAt);
  const end = localParts(endAt);
  const endsAtMidnight = end.clock === '00:00' && dayNumber(end.date) === dayNumber(start.date) + 1;
  return { date: start.date, place: placeId, start: start.clock, end: endsAtMidnight ? '24:00' : end.clock, items: itemIds.map((item) => ({ item })) };
}

// The eval's stop shape, plus our one restriction: no qty and no for.
export function evalStopProblems(stops) {
  if (!Array.isArray(stops)) return ['stops must be a list of stops.'];
  const problems = [];
  for (const [index, stop] of stops.entries()) {
    const at = `stops[${index}]`;
    if (!isPlainObject(stop)) { problems.push(`${at} must be an object.`); continue; }
    for (const key of Object.keys(stop)) if (!stopKeys.has(key)) problems.push(`${at}.${key} is not a stop field. Money is worked out by compute_cost, never written in a stop.`);
    if (dayNumber(stop.date) === null) problems.push(`${at}.date must be a real YYYY-MM-DD date.`);
    if (typeof stop.place !== 'string' || stop.place === '') problems.push(`${at}.place must be a place id.`);
    const start = clockMinutes(stop.start);
    const end = clockMinutes(stop.end);
    if (start === null || start === 24 * 60) problems.push(`${at}.start must be HH:MM.`);
    if (end === null) problems.push(`${at}.end must be HH:MM, 24:00 at the latest.`);
    if (start !== null && end !== null && start >= end) problems.push(`${at}.start must be before end; a stop never crosses midnight.`);
    if (!Array.isArray(stop.items)) problems.push(`${at}.items must be a list of { item }.`);
    else {
      for (const [itemIndex, entry] of stop.items.entries()) {
        const where = `${at}.items[${itemIndex}]`;
        if (!isPlainObject(entry) || typeof entry.item !== 'string' || entry.item === '') problems.push(`${where} must be { item: menu item id }.`);
        else if (Object.keys(entry).some((key) => key !== 'item')) problems.push(`${where} may hold only item: every member takes each item once, so there is no qty or for.`);
      }
    }
  }
  return problems;
}

function refuse(id, detail) { return { ok: false, id, detail }; }

// One line of an eval requests file.
export function readEvalRequest(text, { data } = {}) {
  let line;
  try { line = JSON.parse(text); } catch { return refuse(null, 'The line is not JSON.'); }
  if (!isPlainObject(line)) return refuse(null, 'The line must be a JSON object.');
  const id = typeof line.id === 'string' && line.id !== '' ? line.id : null;
  if (id === null) return refuse(null, 'The request needs an id.');
  if (dayNumber(line.asOf) === null) return refuse(id, 'asOf must be a real YYYY-MM-DD date.');
  if (!Array.isArray(line.dates) || line.dates.length === 0 || !line.dates.every((date) => dayNumber(date) !== null) || new Set(line.dates).size !== line.dates.length) {
    return refuse(id, 'dates must be a non-empty list of different real dates.');
  }
  if (!isPlainObject(line.hours)) return refuse(id, 'hours must be { from, to }.');
  if (typeof line.startingPoint !== 'string' || !data?.place(line.startingPoint)) return refuse(id, `startingPoint ${JSON.stringify(line.startingPoint)} is not a place in the data.`);

  const { budget } = line;
  let request;
  let labels;
  if (!isPlainObject(budget)) return refuse(id, 'budget must be an object.');
  if (budget.kind === 'individual') {
    if (!isMoney(budget.amount)) return refuse(id, 'An individual budget needs amount, in whole VND.');
    request = { kind: 'individual', amountVnd: budget.amount };
    labels = [INDIVIDUAL_MEMBER];
  } else if (budget.kind === 'group') {
    if (!isMoney(budget.total)) return refuse(id, 'A group budget needs total, in whole VND.');
    const { members } = budget;
    if (!Array.isArray(members) || members.length === 0) return refuse(id, 'A group budget needs members.');
    if (!members.every((member) => isPlainObject(member) && typeof member.id === 'string' && labelPattern.test(member.id) && (member.cap === undefined || member.cap === null || isMoney(member.cap)))) {
      return refuse(id, 'Each member needs an id (letters, digits, _ or -) and, when set, a cap in whole VND.');
    }
    labels = members.map((member) => member.id);
    if (new Set(labels).size !== labels.length) return refuse(id, 'Member ids must be different.');
    // A member with no cap is held only by the group total, so the total
    // stands in for the cap: the lowest cap is then the lowest cap set.
    request = { kind: 'group', totalVnd: budget.total, memberCapsVnd: members.map((member) => member.cap ?? budget.total) };
  } else return refuse(id, 'budget.kind must be individual or group.');

  if (!isPlainObject(line.interests)) return refuse(id, 'interests must map each member to a list.');
  const party = [];
  for (const label of labels) {
    const listed = line.interests[label];
    if (!Array.isArray(listed) || !listed.every((interest) => typeof interest === 'string')) return refuse(id, `interests.${label} must be a list of strings.`);
    party.push({ label, interests: [...new Set(listed.filter((interest) => interestSet.has(interest)))] });
  }

  const trip = {
    dates: [...line.dates].sort(),
    dayStart: line.hours.from,
    dayEnd: line.hours.to,
    budget: request,
    interests: [...new Set(party.flatMap((member) => member.interests))],
    start: { placeId: line.startingPoint },
    asOf: line.asOf
  };
  // The app's limit of ten interests is for one user's choice; a group's
  // members together can have more, so the union is not held to it.
  const checked = validateTripRequest({ ...trip, interests: [] }, { data });
  if (!checked.ok) return refuse(id, checked.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '));
  return { ok: true, id, request: trip, party };
}

// Eval weather for one request: the hours of its 7-day forecast window only.
// Past asOf + 6 there is no forecast, so no hour is rainy (the eval's rule).
// Without asOf (a fixed forecast for a demonstration) every day is kept.
export function weatherFromEval(weather, { asOf = null } = {}) {
  if (!isPlainObject(weather) || !isPlainObject(weather.days)) throw new TypeError('weather.json needs "days", an object keyed by date.');
  const entries = [];
  const holidays = [];
  for (const [date, day] of Object.entries(weather.days)) {
    if (dayNumber(date) === null) throw new TypeError(`weather.json: ${date} is not a real date.`);
    if (!isPlainObject(day) || !Array.isArray(day.rain) || day.rain.length !== 24) throw new TypeError(`weather.json: ${date} needs 24 rain values.`);
    if (!day.rain.every((value) => value === null || (Number.isFinite(value) && value >= 0 && value <= 100))) throw new TypeError(`weather.json: ${date} has a rain value outside 0..100.`);
    if (typeof day.holiday === 'string' && day.holiday !== '') holidays.push({ date, name: day.holiday });
    if (asOf !== null && !inForecast(asOf, date)) continue;
    day.rain.forEach((percent, hour) => {
      if (percent !== null) entries.push({ hour: instantOf(date, hhmm(hour * 60)), rainProbability: percent / 100 });
    });
  }
  return createWeatherTable(entries, { holidays });
}
