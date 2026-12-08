// Time helpers for the product owners' data (atp-data-export/README.md).
//
// Opening hours are local Vietnam time (UTC+7, no daylight saving), written
// "HH:MM". A closing time past 24:00 belongs to the day the period starts:
// Saturday [["19:00", "26:00"]] closes at 02:00 on Sunday.
//
// Every instant in the system is an ISO 8601 string with an explicit offset.
// The weekday and minute are always read in Vietnam time, never in the
// server's or the browser's time zone, and never in UTC.

export const VIETNAM_OFFSET_MINUTES = 7 * 60;
export const WEEKDAYS = Object.freeze(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const offsetMs = VIETNAM_OFFSET_MINUTES * minuteMs;
const maxClockMinutes = 48 * 60;
const instantPattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const clockPattern = /^(\d{2}):(\d{2})$/;

export function parseInstant(value) {
  if (typeof value !== 'string') return null;
  const match = instantPattern.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00', , offset] = match;
  const calendar = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    calendar.getUTCFullYear() !== Number(year)
    || calendar.getUTCMonth() !== Number(month) - 1
    || calendar.getUTCDate() !== Number(day)
    || Number(hour) > 23
    || Number(minute) > 59
    || Number(second) > 59
  ) return null;
  if (offset !== 'Z') {
    const [offsetHours, offsetMinutes] = offset.slice(1).split(':').map(Number);
    if (offsetHours > 14 || offsetMinutes > 59) return null;
  }
  const milliseconds = Date.parse(value);
  return Number.isNaN(milliseconds) ? null : milliseconds;
}

function vietnamDayStart(milliseconds) {
  return Math.floor((milliseconds + offsetMs) / dayMs) * dayMs - offsetMs;
}

export function toVietnamLocal(value) {
  const milliseconds = typeof value === 'number' ? value : parseInstant(value);
  if (!Number.isFinite(milliseconds)) return null;
  const local = new Date(milliseconds + offsetMs);
  return {
    date: local.toISOString().slice(0, 10),
    weekday: WEEKDAYS[local.getUTCDay()],
    minuteOfDay: local.getUTCHours() * 60 + local.getUTCMinutes()
  };
}

export function parseClock(value) {
  const match = typeof value === 'string' ? clockPattern.exec(value) : null;
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59) return null;
  const total = hours * 60 + minutes;
  return total <= maxClockMinutes ? total : null;
}

function parsePeriod(period) {
  if (!Array.isArray(period) || period.length !== 2) return null;
  const opens = parseClock(period[0]);
  const closes = parseClock(period[1]);
  if (opens === null || closes === null || opens >= 24 * 60 || opens >= closes) return null;
  return [opens, closes];
}

export function hasOpeningPeriods(openingHours) {
  if (!openingHours || typeof openingHours !== 'object' || Array.isArray(openingHours)) return false;
  let periods = 0;
  for (const weekday of WEEKDAYS) {
    const day = openingHours[weekday];
    if (!Array.isArray(day)) return false;
    for (const period of day) {
      if (!parsePeriod(period)) return false;
      periods += 1;
    }
  }
  return periods > 0;
}

// Absolute opening intervals [startMs, endMs) that may cover the range
// [fromMs, toMs]. The day before is included because its periods can run past
// midnight. Overlapping and back-to-back intervals are merged, so a place open
// 00:00-24:00 every day is one continuous interval.
function openingIntervals(openingHours, fromMs, toMs) {
  const intervals = [];
  for (let dayStart = vietnamDayStart(fromMs) - dayMs; dayStart <= toMs; dayStart += dayMs) {
    const weekday = WEEKDAYS[new Date(dayStart + offsetMs).getUTCDay()];
    for (const period of openingHours[weekday] ?? []) {
      const parsed = parsePeriod(period);
      if (parsed) intervals.push([dayStart + parsed[0] * minuteMs, dayStart + parsed[1] * minuteMs]);
    }
  }
  intervals.sort((first, second) => first[0] - second[0]);
  const merged = [];
  for (const interval of intervals) {
    const last = merged.at(-1);
    if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
    else merged.push([...interval]);
  }
  return merged;
}

export function isOpenAt(openingHours, instant) {
  const milliseconds = parseInstant(instant);
  if (milliseconds === null || !hasOpeningPeriods(openingHours)) return false;
  return openingIntervals(openingHours, milliseconds, milliseconds)
    .some(([start, end]) => milliseconds >= start && milliseconds < end);
}

export function isOpenThroughout(openingHours, startInstant, endInstant) {
  const start = parseInstant(startInstant);
  const end = parseInstant(endInstant);
  if (start === null || end === null || end <= start || !hasOpeningPeriods(openingHours)) return false;
  return openingIntervals(openingHours, start, end)
    .some(([opens, closes]) => start >= opens && end <= closes);
}

// An instant written in Vietnam time with its offset, e.g. 2026-12-11T09:15:00+07:00.
export function formatVietnamInstant(milliseconds) {
  return `${new Date(milliseconds + offsetMs).toISOString().slice(0, 19)}+07:00`;
}

// The opening periods that overlap [startInstant, endInstant), as Vietnam-time
// instants. Tools give these to the model so it plans with real opening times.
export function openingsBetween(openingHours, startInstant, endInstant) {
  const start = parseInstant(startInstant);
  const end = parseInstant(endInstant);
  if (start === null || end === null || end <= start || !hasOpeningPeriods(openingHours)) return [];
  return openingIntervals(openingHours, start, end)
    .filter(([opens, closes]) => opens < end && closes > start)
    .map(([opens, closes]) => ({ opensAt: formatVietnamInstant(opens), closesAt: formatVietnamInstant(closes) }));
}
