import { validatePlanShape } from './plan-schema.mjs';
import { INTERESTS } from './profiles.mjs';
import { computeSpending, validateBudget } from './spending.mjs';
import { formatVietnamInstant, isOpenAt, openingsBetween, parseClock, parseInstant } from './vn-time.mjs';
import { RAIN_THRESHOLD } from './weather.mjs';

// The seven JSON tools of the brief (section 3), the only way the model
// reaches data (docs/agent.md). Every call:
//
//   tools.call(name, args, ctx) → { ok: true, result } | { ok: false, error: { code, detail } }
//
// ctx is built by the server from the verified session: { userId, groupId,
// budget }. No tool reads a user, a group or a budget from args, and every
// args object is strict, so an injected "userId" is refused, not ignored.
// Results are fresh copies and never contain user ids, names or emails.

export const TOOL_NAMES = Object.freeze(['get_profile', 'search_places', 'get_menu', 'get_travel_time', 'get_weather', 'compute_cost', 'validate_plan']);

export const TOOL_LIMITS = Object.freeze({ searchDefault: 20, searchMax: 30, menuPlacesMax: 20, travelPlacesMax: 13, weatherDaysMax: 3 });

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const clockSchema = { type: 'string', pattern: '^\\d{2}:\\d{2}$' };
const dateSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const instantSchema = { type: 'string', description: 'ISO 8601 instant with an offset, e.g. 2026-12-11T09:00:00+07:00' };
const stopsSchema = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['placeId', 'itemIds', 'startAt', 'endAt'],
    properties: {
      placeId: { type: 'string' },
      itemIds: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string' } },
      startAt: instantSchema,
      endAt: instantSchema
    }
  }
};

const strict = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });

export const TOOL_DEFINITIONS = Object.freeze({
  get_profile: {
    description: 'Interests and already visited places of each member of the trip, numbered member 1, 2, ... The trip and its members come from the session.',
    input_schema: strict({})
  },
  search_places: {
    description: 'Checked places that can be scheduled (with opening hours, a ticket price and a menu), filtered by category, district, price level, interests and opening time in Vietnam time. Best interest match first.',
    input_schema: strict({
      category: { type: 'string' },
      district: { type: 'string' },
      priceLevelMax: { type: 'integer', minimum: 1, maximum: 4 },
      interests: { type: 'array', maxItems: INTERESTS.length, items: { type: 'string', enum: [...INTERESTS] } },
      openAt: instantSchema,
      openOn: strict({ dates: { type: 'array', minItems: 1, maxItems: 3, items: dateSchema }, from: clockSchema, to: clockSchema }, ['dates', 'from', 'to']),
      limit: { type: 'integer', minimum: 1, maximum: TOOL_LIMITS.searchMax }
    })
  },
  get_menu: {
    description: 'Menu items and tickets with prices in VND for one or more places. A stop chooses its items from its own place only.',
    input_schema: strict({ placeIds: { type: 'array', minItems: 1, maxItems: TOOL_LIMITS.menuPlacesMax, items: { type: 'string' } } }, ['placeIds'])
  },
  get_travel_time: {
    description: 'Motorbike minutes between places, from the precomputed matrix. minutes[i][j] is from placeIds[i] to placeIds[j]; the two directions can differ.',
    input_schema: strict({ placeIds: { type: 'array', minItems: 2, maxItems: TOOL_LIMITS.travelPlacesMax, items: { type: 'string' } } }, ['placeIds'])
  },
  get_weather: {
    description: 'Hourly chance of rain (0 to 1) in Vietnam time and public holidays for the trip dates. Outdoor places are not scheduled when rain is above 0.6.',
    input_schema: strict({ dates: { type: 'array', minItems: 1, maxItems: TOOL_LIMITS.weatherDaysMax, items: dateSchema } }, ['dates'])
  },
  compute_cost: {
    description: 'Spending per stop, per person and for the group, with the session budget limits. Plain code: the only place money is added up.',
    input_schema: strict({ stops: stopsSchema }, ['stops'])
  },
  validate_plan: {
    description: 'Runs the backend validator on a schedule: places and items exist, opening hours, travel gaps, spending, rain. Returns the issues by rule.',
    input_schema: strict({ stops: stopsSchema }, ['stops'])
  }
});

class ToolError extends Error {
  constructor(code, detail) { super(detail); this.code = code; }
}

const invalid = (detail) => new ToolError('invalid-arguments', detail);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const interestSet = new Set(INTERESTS);

function requireArgs(args, allowed) {
  if (!isPlainObject(args)) throw invalid('Arguments must be a JSON object.');
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw invalid(`Unknown argument ${key}. The user, group and budget come from the session.`);
  }
}

function isDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function requireDates(dates, max) {
  if (!Array.isArray(dates) || dates.length < 1 || dates.length > max || !dates.every(isDate) || new Set(dates).size !== dates.length) {
    throw invalid(`dates must list 1 to ${max} distinct real YYYY-MM-DD days.`);
  }
}

function requirePlaceIds(data, placeIds, min, max) {
  if (!Array.isArray(placeIds) || placeIds.length < min || placeIds.length > max || new Set(placeIds).size !== placeIds.length) {
    throw invalid(`placeIds must list ${min} to ${max} distinct places.`);
  }
  for (const placeId of placeIds) {
    if (typeof placeId !== 'string' || !data.isEligible(placeId)) throw invalid(`${String(placeId)} is not a place that can be scheduled.`);
  }
}

// Lower case, no Vietnamese marks, words only: "Thủ Đức (Quận 2)" → ["thu", "duc", "quan", "2"].
function words(text) {
  return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function districtMatches(district, filter) {
  const wanted = words(filter);
  const have = words(district);
  for (let start = 0; start + wanted.length <= have.length; start += 1) {
    if (wanted.every((word, index) => have[start + index] === word)) return true;
  }
  return false;
}

function vietnamDayInstant(date, clock) {
  const midnight = Date.UTC(...date.split('-').map((part, index) => Number(part) - (index === 1 ? 1 : 0))) - 7 * 60 * 60_000;
  return formatVietnamInstant(midnight + clock * 60_000);
}

function describePlace(place, openings) {
  return {
    placeId: place.id,
    name: place.name,
    nameEn: place.name_en,
    category: place.category,
    district: place.district,
    description: place.description,
    indoorOutdoor: place.indoor_outdoor,
    priceLevel: place.price_level,
    typicalDurationMin: place.typical_duration_min,
    interests: [...place.interests],
    openingHours: structuredClone(place.opening_hours),
    openingHoursNote: place.opening_hours_note ?? null,
    ...(openings ? { openings } : {})
  };
}

export function createTools({ data, profiles, groupMembers, weather, validatePlan }) {
  const categories = new Set(data.places.map((place) => place.category));

  function members(ctx) {
    if (!ctx.groupId) return [ctx.userId];
    const userIds = groupMembers(ctx.groupId, ctx.userId);
    if (!Array.isArray(userIds) || !userIds.includes(ctx.userId)) throw new ToolError('forbidden', 'The session user is not a member of this group.');
    return userIds;
  }

  function sessionBudget(ctx) {
    if (!validateBudget(ctx.budget).ok) throw new ToolError('forbidden', 'The session has no valid budget for this trip.');
    return ctx.budget;
  }

  function stopsFrom(args) {
    requireArgs(args, ['stops']);
    const shape = validatePlanShape({ stops: args.stops });
    return { stops: args.stops, shape };
  }

  const handlers = {
    get_profile(args, ctx) {
      requireArgs(args, []);
      return { members: members(ctx).map((userId, index) => ({ member: index + 1, ...profiles.get(userId) })) };
    },

    search_places(args) {
      requireArgs(args, ['category', 'district', 'priceLevelMax', 'interests', 'openAt', 'openOn', 'limit']);
      const { category, district, priceLevelMax, interests = [], openAt, openOn, limit = TOOL_LIMITS.searchDefault } = args;
      if (category !== undefined && !categories.has(category)) throw invalid(`Unknown category. Use one of: ${[...categories].join(', ')}.`);
      if (district !== undefined && (typeof district !== 'string' || words(district).length === 0 || district.length > 40)) throw invalid('district must be a district name.');
      if (priceLevelMax !== undefined && (!Number.isInteger(priceLevelMax) || priceLevelMax < 1 || priceLevelMax > 4)) throw invalid('priceLevelMax must be 1 to 4.');
      if (!Array.isArray(interests) || interests.length > INTERESTS.length || !interests.every((interest) => interestSet.has(interest)) || new Set(interests).size !== interests.length) throw invalid(`interests must be distinct values from: ${INTERESTS.join(', ')}.`);
      if (openAt !== undefined && parseInstant(openAt) === null) throw invalid('openAt must be an ISO 8601 instant with an offset.');
      if (!Number.isInteger(limit) || limit < 1 || limit > TOOL_LIMITS.searchMax) throw invalid(`limit must be 1 to ${TOOL_LIMITS.searchMax}.`);
      let windows = null;
      if (openOn !== undefined) {
        if (!isPlainObject(openOn)) throw invalid('openOn must be { dates, from, to }.');
        requireArgs(openOn, ['dates', 'from', 'to']);
        requireDates(openOn.dates, TOOL_LIMITS.weatherDaysMax);
        const from = parseClock(openOn.from);
        const to = parseClock(openOn.to);
        if (from === null || to === null || from >= to || to > 24 * 60) throw invalid('openOn.from and openOn.to must be HH:MM with from before to, ending by 24:00.');
        windows = openOn.dates.map((date) => [vietnamDayInstant(date, from), vietnamDayInstant(date, to)]);
      }

      const wanted = new Set(interests);
      const matches = [];
      for (const place of data.eligiblePlaces()) {
        if (category !== undefined && place.category !== category) continue;
        if (district !== undefined && !districtMatches(place.district, district)) continue;
        if (priceLevelMax !== undefined && place.price_level > priceLevelMax) continue;
        if (openAt !== undefined && !isOpenAt(place.opening_hours, openAt)) continue;
        let openings;
        if (windows) {
          const seen = new Map();
          for (const [start, end] of windows) {
            // Only the open time inside the asked window, so every time the
            // model reads is one it may schedule.
            for (const opening of openingsBetween(place.opening_hours, start, end)) {
              const opensAt = formatVietnamInstant(Math.max(parseInstant(opening.opensAt), parseInstant(start)));
              const closesAt = formatVietnamInstant(Math.min(parseInstant(opening.closesAt), parseInstant(end)));
              seen.set(opensAt, { opensAt, closesAt });
            }
          }
          if (seen.size === 0) continue;
          openings = [...seen.values()];
        }
        const score = place.interests.filter((interest) => wanted.has(interest)).length;
        matches.push({ score, place, openings });
      }
      matches.sort((first, second) => second.score - first.score || first.place.id.localeCompare(second.place.id));
      return { places: matches.slice(0, limit).map(({ place, openings }) => describePlace(place, openings)) };
    },

    get_menu(args) {
      requireArgs(args, ['placeIds']);
      requirePlaceIds(data, args.placeIds, 1, TOOL_LIMITS.menuPlacesMax);
      return {
        menus: args.placeIds.map((placeId) => ({
          placeId,
          items: data.menuOf(placeId).map((item) => ({ itemId: item.item_id, name: item.name, kind: item.kind, priceVnd: item.price_vnd }))
        }))
      };
    },

    get_travel_time(args) {
      requireArgs(args, ['placeIds']);
      requirePlaceIds(data, args.placeIds, 2, TOOL_LIMITS.travelPlacesMax);
      return { placeIds: [...args.placeIds], minutes: args.placeIds.map((from) => args.placeIds.map((to) => data.travelMinutes(from, to))) };
    },

    get_weather(args) {
      requireArgs(args, ['dates']);
      requireDates(args.dates, TOOL_LIMITS.weatherDaysMax);
      const hourly = [];
      let hoursWithoutForecast = 0;
      for (const date of args.dates) {
        for (let hour = 0; hour < 24; hour += 1) {
          const instant = vietnamDayInstant(date, hour * 60);
          const rainProbability = weather.rainProbabilityAt(instant);
          if (rainProbability === null) hoursWithoutForecast += 1;
          else hourly.push({ hour: instant, rainProbability });
        }
      }
      const holidays = args.dates.filter((date) => weather.isHoliday(date)).map((date) => ({ date, name: weather.holidayName(date) }));
      return { hourly, holidays, hoursWithoutForecast, rainThreshold: RAIN_THRESHOLD };
    },

    compute_cost(args, ctx) {
      const { stops, shape } = stopsFrom(args);
      if (!shape.ok) throw invalid(shape.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '));
      return computeSpending({ stops, data, budget: sessionBudget(ctx) });
    },

    validate_plan(args, ctx) {
      const { stops, shape } = stopsFrom(args);
      if (!shape.ok) return { valid: false, issues: shape.issues };
      const issues = validatePlan({ plan: { stops }, budget: sessionBudget(ctx), userId: ctx.userId, groupId: ctx.groupId ?? null });
      return { valid: issues.length === 0, issues };
    }
  };

  return Object.freeze({
    call(name, args, ctx) {
      try {
        if (!Object.hasOwn(handlers, name)) throw new ToolError('unknown-tool', `There is no tool named ${String(name)}.`);
        if (!ctx || typeof ctx.userId !== 'string' || ctx.userId === '') throw new ToolError('forbidden', 'A signed-in session is required.');
        return { ok: true, result: structuredClone(handlers[name](args, ctx)) };
      } catch (error) {
        if (error instanceof ToolError) return { ok: false, error: { code: error.code, detail: error.message } };
        throw error;
      }
    }
  });
}
