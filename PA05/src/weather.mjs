import { RULES } from './plan-schema.mjs';
import { parseInstant } from './vn-time.mjs';

// Weather and holidays behind one table (docs/contracts.md, contract C9).
//
// A provider (Open-Meteo live, a recorded file in tests, or whatever the
// lecturer's travel-eval package ships) only has to produce hourly entries:
//
//   [{ hour: ISO instant on the hour with an offset, rainProbability: 0..1 }]
//
// Open-Meteo reports percent; its adapter divides by 100 before calling
// createWeatherTable. Everything that reads weather (the get_weather tool,
// the validator's rain rule, the review screen) reads this table.
//
// Product owners' README: an outdoor place is blocked when the chance of
// rain is above 60 percent. A visit is judged on the worst hour it touches.

export const RAIN_THRESHOLD = 0.6;

const hourMs = 60 * 60_000;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function isRainy(probability) {
  return typeof probability === 'number' && probability > RAIN_THRESHOLD;
}

function hourStart(ms) { return Math.floor(ms / hourMs) * hourMs; }

export function createWeatherTable(entries, { holidays = [], sampleRainDate = null } = {}) {
  if (!Array.isArray(entries)) throw new TypeError('Weather entries must be an array.');
  const byHour = new Map();
  for (const [index, entry] of entries.entries()) {
    const ms = parseInstant(entry?.hour);
    if (ms === null || ms % hourMs !== 0) throw new TypeError(`Weather entry ${index} must start on the hour, with an offset.`);
    const probability = entry.rainProbability;
    if (typeof probability !== 'number' || !Number.isFinite(probability) || probability < 0 || probability > 1) {
      throw new TypeError(`Weather entry ${index} must have a rainProbability from 0 to 1.`);
    }
    if (byHour.has(ms)) throw new TypeError(`Weather entry ${index} repeats an hour.`);
    byHour.set(ms, probability);
  }

  if (!Array.isArray(holidays)) throw new TypeError('holidays must be an array.');
  const holidayNames = new Map();
  for (const [index, holiday] of holidays.entries()) {
    if (!datePattern.test(holiday?.date ?? '') || typeof holiday.name !== 'string' || holiday.name === '') {
      throw new TypeError(`Holiday ${index} must have a YYYY-MM-DD date and a name.`);
    }
    holidayNames.set(holiday.date, holiday.name);
  }

  function rainProbabilityAt(instant) {
    const ms = parseInstant(instant);
    return ms === null ? null : byHour.get(hourStart(ms)) ?? null;
  }

  // The worst hour in [start, end). null when the visit is invalid, or when an
  // hour it touches has no forecast and no other hour is rainy: unknown is
  // never reported as dry, and never hides a rainy hour beside it.
  function maxRainProbabilityDuring(startInstant, endInstant) {
    const start = parseInstant(startInstant);
    const end = parseInstant(endInstant);
    if (start === null || end === null || end <= start) return null;
    let worst = 0;
    let unknown = false;
    for (let ms = hourStart(start); ms < end; ms += hourMs) {
      const probability = byHour.get(ms);
      if (probability === undefined) unknown = true;
      else worst = Math.max(worst, probability);
    }
    return unknown && !isRainy(worst) ? null : worst;
  }

  return Object.freeze({
    // The date whose rain is a sample (open-meteo.mjs), or null.
    sampleRainDate,
    // The end of the last hour with a forecast, in ms; null when there is none.
    coversUntil: byHour.size ? [...byHour.keys()].reduce((last, ms) => Math.max(last, ms)) + hourMs : null,
    rainProbabilityAt,
    maxRainProbabilityDuring,
    isHoliday: (date) => holidayNames.has(date),
    holidayName: (date) => holidayNames.get(date) ?? null
  });
}

// The validator's rain rule. Outdoor stops in a rainy hour are issues; stops
// whose hours have no forecast are listed so the caller can warn about them.
export function rainIssues({ stops, data, weather }) {
  const issues = [];
  const unknownStopIndexes = [];
  for (const [stopIndex, stop] of stops.entries()) {
    const place = data.place(stop?.placeId);
    if (!place || place.indoor_outdoor !== 'outdoor') continue;
    const probability = weather.maxRainProbabilityDuring(stop.startAt, stop.endAt);
    if (probability === null) unknownStopIndexes.push(stopIndex);
    else if (isRainy(probability)) {
      issues.push({
        rule: RULES.RAIN,
        stopIndex,
        detail: `Stop ${stopIndex + 1} is outdoors with a ${Math.round(probability * 100)}% chance of rain (above ${RAIN_THRESHOLD * 100}%).`
      });
    }
  }
  return { issues, unknownStopIndexes };
}
