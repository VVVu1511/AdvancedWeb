import { evalStopProblems, instantOf, toInternalStop } from './eval-format.mjs';
import { RULES, validatePlanShape } from './plan-schema.mjs';
import { computeSpending, validateBudget } from './spending.mjs';
import { isOpenAt, openingsBetween, parseInstant } from './vn-time.mjs';
import { RAIN_THRESHOLD } from './weather.mjs';

// The seven JSON tools of the brief (section 3), the only way the model
// reaches data (docs/agent.md; docs/contracts.md, C5 and C7).
// Their arguments are exactly those of the lecturer's tool-call log
// (travel-eval/README.md), so every logged call has the structure the eval
// checks. Every call:
//
//   tools.call(name, args, ctx) → { ok: true, result } | { ok: false, error: { code, detail } }
//
// ctx is built by the server from the verified session: { userId, groupId,
// budget, trip: { dayStart, dayEnd }, interests }. No tool reads a user, a
// group, a budget or the trip hours from args, and every args object is
// strict, so an injected "userId" is refused, not ignored. Members are named
// by labels of the session's party (me, or m1, m2... in group order), never
// by account ids. Results are fresh copies and never contain user ids, names
// or emails.

export const TOOL_NAMES = Object.freeze(['get_profile', 'search_places', 'get_menu', 'get_travel_time', 'get_weather', 'compute_cost', 'validate_plan']);

export const TOOL_LIMITS = Object.freeze({ searchResults: 20 });

const dateSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const clockSchema = { type: 'string', pattern: '^\\d{2}:\\d{2}$' };
const stopsSchema = {
  type: 'array',
  description: 'Stops in the plan format: { date, place, start: "HH:MM", end: "HH:MM", items: [{ item }] }, Vietnam time. Every member takes each item once.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['date', 'place', 'start', 'end', 'items'],
    properties: {
      date: dateSchema,
      place: { type: 'string' },
      start: clockSchema,
      end: clockSchema,
      items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['item'], properties: { item: { type: 'string' } } } }
    }
  }
};

const strict = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });

export const TOOL_DEFINITIONS = Object.freeze({
  get_profile: {
    description: 'Interests and already visited places of one member of the trip, named by label: me on a trip for one, m1, m2... in a group. The trip and its members come from the session.',
    input_schema: strict({ member: { type: 'string' } }, ['member'])
  },
  search_places: {
    description: 'Checked places that can be scheduled (opening hours, a ticket price and a menu), filtered by type (category), district, setting (indoor or outdoor), and price level (at most). With a date, only places open that date within the trip hours, with their opening periods; with a date and a time, places open then. Best match to the trip\'s interests first.',
    input_schema: strict({
      type: { type: 'string' },
      district: { type: 'string' },
      setting: { type: 'string', enum: ['indoor', 'outdoor'] },
      date: dateSchema,
      time: clockSchema,
      priceLevel: { type: 'integer', minimum: 1, maximum: 4 }
    })
  },
  get_menu: {
    description: 'Menu items and tickets of one place, with prices in VND per person. A stop chooses its items from its own place only.',
    input_schema: strict({ place: { type: 'string' } }, ['place'])
  },
  get_travel_time: {
    description: 'Motorbike minutes from one place to another, from the precomputed matrix. The two directions can differ.',
    input_schema: strict({ from: { type: 'string' }, to: { type: 'string' } }, ['from', 'to'])
  },
  get_weather: {
    description: 'Hourly chance of rain in percent (Vietnam time) and the public holiday of one date, or of one hour. Outdoor places are not scheduled in an hour above 60%.',
    input_schema: strict({ date: dateSchema, hour: { type: 'integer', minimum: 0, maximum: 23 } }, ['date'])
  },
  compute_cost: {
    description: 'Spending per stop and per member, and the session budget limits. Plain code: the only place money is added up.',
    input_schema: strict({ stops: stopsSchema }, ['stops'])
  },
  validate_plan: {
    description: 'Runs the backend validator on a schedule: places and items exist, opening hours, travel gaps including the ride from the start place, spending, rain, the trip days and hours. Returns the issues by rule.',
    input_schema: strict({ stops: stopsSchema }, ['stops'])
  }
});

class ToolError extends Error {
  constructor(code, detail) { super(detail); this.code = code; }
}

const invalid = (detail) => new ToolError('invalid-arguments', detail);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const minuteMs = 60_000;

function requireArgs(args, allowed, required = []) {
  if (!isPlainObject(args)) throw invalid('Arguments must be a JSON object.');
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw invalid(`Unknown argument ${key}. The user, group, budget and trip come from the session.`);
  }
  for (const key of required) if (!Object.hasOwn(args, key)) throw invalid(`Missing argument ${key}.`);
}

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

const isClock = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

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

// The opening periods of a place on a date, inside [from, to) of that date,
// as local clock times; touching periods are joined and midnight is 24:00.
function openingsOn(place, date, from, to) {
  const dayStart = parseInstant(instantOf(date, '00:00'));
  const windowStart = parseInstant(instantOf(date, from));
  const windowEnd = parseInstant(instantOf(date, to));
  const periods = [];
  for (const opening of openingsBetween(place.opening_hours, instantOf(date, from), instantOf(date, to))) {
    const opens = Math.max(parseInstant(opening.opensAt), windowStart);
    const closes = Math.min(parseInstant(opening.closesAt), windowEnd);
    if (closes <= opens) continue;
    const last = periods.at(-1);
    if (last && opens <= last.closes) last.closes = Math.max(last.closes, closes);
    else periods.push({ opens, closes });
  }
  const clock = (ms) => {
    const minutes = (ms - dayStart) / minuteMs;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  };
  return periods.map(({ opens, closes }) => ({ from: clock(opens), to: clock(closes) }));
}

function describePlace(place, extra) {
  return {
    placeId: place.id,
    name: place.name,
    nameEn: place.name_en,
    category: place.category,
    district: place.district,
    description: place.description,
    setting: place.indoor_outdoor,
    priceLevel: place.price_level,
    typicalDurationMin: place.typical_duration_min,
    interests: [...place.interests],
    openingHoursNote: place.opening_hours_note ?? null,
    ...extra
  };
}

const defaultLabels = (userIds, ctx) => (ctx.groupId ? userIds.map((_, index) => `m${index + 1}`) : ['me']);

export function createTools({ data, profiles, groupMembers, weather, validatePlan, memberLabels = defaultLabels }) {
  const categories = new Set(data.places.map((place) => place.category));

  function members(ctx) {
    if (!ctx.groupId) return [ctx.userId];
    const userIds = groupMembers(ctx.groupId, ctx.userId);
    if (!Array.isArray(userIds) || !userIds.includes(ctx.userId)) throw new ToolError('forbidden', 'The session user is not a member of this group.');
    return userIds;
  }

  // The trip's members as the model may name them: labels, never account ids.
  function party(ctx) {
    const userIds = members(ctx);
    const labels = memberLabels(userIds, ctx);
    if (!Array.isArray(labels) || labels.length !== userIds.length) throw new ToolError('forbidden', 'The session has no labels for its members.');
    return userIds.map((userId, index) => ({ userId, label: labels[index] }));
  }

  // Whether the session could pay for the place's cheapest item at all: per
  // person against the amount or the lowest cap, and for the whole party
  // against the group total. The same limits as compute_cost.
  function affordable(place, ctx) {
    if (!validateBudget(ctx.budget).ok) return true;
    const prices = data.menuOf(place.id).map((item) => item.price_vnd);
    if (prices.length === 0) return true;
    const { perPersonLimitVnd, groupTotalLimitVnd, partySize } = computeSpending({ stops: [], data, budget: ctx.budget });
    const cheapest = Math.min(...prices);
    return cheapest <= perPersonLimitVnd && cheapest * partySize <= groupTotalLimitVnd;
  }

  function sessionBudget(ctx) {
    if (!validateBudget(ctx.budget).ok) throw new ToolError('forbidden', 'The session has no valid budget for this trip.');
    return ctx.budget;
  }

  // Eval stops → our stops, with the problems the model must fix.
  function stopsFrom(args) {
    requireArgs(args, ['stops'], ['stops']);
    const problems = evalStopProblems(args.stops);
    if (problems.length) return { stops: null, issues: problems.map((detail) => ({ rule: RULES.SCHEMA, detail })) };
    const stops = args.stops.map(toInternalStop);
    const shape = validatePlanShape({ stops });
    return shape.ok ? { stops, issues: [] } : { stops: null, issues: shape.issues };
  }

  const handlers = {
    get_profile(args, ctx) {
      requireArgs(args, ['member'], ['member']);
      const everyone = party(ctx);
      const found = everyone.find((entry) => entry.label === args.member);
      if (!found) throw invalid(`member must be one of the trip's members: ${everyone.map((entry) => entry.label).join(', ')}.`);
      return { member: found.label, ...profiles.get(found.userId) };
    },

    search_places(args, ctx) {
      requireArgs(args, ['type', 'district', 'setting', 'date', 'time', 'priceLevel']);
      const { type, district, setting, date, time, priceLevel } = args;
      if (type !== undefined && !categories.has(type)) throw invalid(`Unknown type. Use one of: ${[...categories].join(', ')}.`);
      if (district !== undefined && (typeof district !== 'string' || words(district).length === 0 || district.length > 40)) throw invalid('district must be a district name.');
      if (setting !== undefined && setting !== 'indoor' && setting !== 'outdoor') throw invalid('setting must be indoor or outdoor.');
      if (priceLevel !== undefined && (!Number.isInteger(priceLevel) || priceLevel < 1 || priceLevel > 4)) throw invalid('priceLevel must be 1 to 4.');
      if (date !== undefined && !isDate(date)) throw invalid('date must be a real YYYY-MM-DD day.');
      if (time !== undefined && (!isClock(time) || date === undefined)) throw invalid('time must be HH:MM and comes with a date.');

      const from = ctx.trip?.dayStart ?? '00:00';
      const to = ctx.trip?.dayEnd ?? '24:00';
      const wanted = new Set([...party(ctx).flatMap(({ userId }) => profiles.get(userId).interests), ...(ctx.interests ?? [])]);
      const matches = [];
      for (const place of data.eligiblePlaces()) {
        if (type !== undefined && place.category !== type) continue;
        if (district !== undefined && !districtMatches(place.district, district)) continue;
        if (setting !== undefined && place.indoor_outdoor !== setting) continue;
        if (priceLevel !== undefined && place.price_level > priceLevel) continue;
        if (!affordable(place, ctx)) continue;
        let extra = { openingHours: structuredClone(place.opening_hours) };
        if (date !== undefined) {
          if (time !== undefined && !isOpenAt(place.opening_hours, instantOf(date, time))) continue;
          // Only the open time inside the trip hours, so every time the
          // model reads is one it may schedule.
          const openings = openingsOn(place, date, from, to);
          if (openings.length === 0) continue;
          extra = { openings };
        }
        const score = place.interests.filter((interest) => wanted.has(interest)).length;
        matches.push({ score, place, extra });
      }
      matches.sort((first, second) => second.score - first.score || first.place.id.localeCompare(second.place.id));
      return {
        ...(date !== undefined ? { date } : {}),
        total: matches.length,
        places: matches.slice(0, TOOL_LIMITS.searchResults).map(({ place, extra }) => describePlace(place, extra))
      };
    },

    get_menu(args) {
      requireArgs(args, ['place'], ['place']);
      if (typeof args.place !== 'string' || !data.isEligible(args.place)) throw invalid(`${String(args.place)} is not a place that can be scheduled.`);
      return { place: args.place, items: data.menuOf(args.place).map((item) => ({ item: item.item_id, name: item.name, kind: item.kind, priceVnd: item.price_vnd })) };
    },

    get_travel_time(args) {
      requireArgs(args, ['from', 'to'], ['from', 'to']);
      for (const key of ['from', 'to']) {
        if (typeof args[key] !== 'string' || !data.place(args[key])) throw invalid(`${key} must be a place id in the data.`);
      }
      return { from: args.from, to: args.to, minutes: data.travelMinutes(args.from, args.to) };
    },

    get_weather(args) {
      requireArgs(args, ['date', 'hour'], ['date']);
      if (!isDate(args.date)) throw invalid('date must be a real YYYY-MM-DD day.');
      if (args.hour !== undefined && (!Number.isInteger(args.hour) || args.hour < 0 || args.hour > 23)) throw invalid('hour must be a whole number from 0 to 23.');
      const hours = args.hour === undefined ? Array.from({ length: 24 }, (_, hour) => hour) : [args.hour];
      const rain = [];
      for (const hour of hours) {
        const probability = weather.rainProbabilityAt(instantOf(args.date, `${String(hour).padStart(2, '0')}:00`));
        if (probability !== null) rain.push({ hour, percent: Math.round(probability * 100) });
      }
      return { date: args.date, holiday: weather.holidayName(args.date), forecast: rain.length > 0, rain, rainAbovePercentBlocksOutdoor: RAIN_THRESHOLD * 100 };
    },

    compute_cost(args, ctx) {
      const { stops, issues } = stopsFrom(args);
      if (!stops) throw invalid(issues.map((issue) => `${issue.path ? `${issue.path}: ` : ''}${issue.detail}`).join(' '));
      const spending = computeSpending({ stops, data, budget: sessionBudget(ctx) });
      const labels = party(ctx).map((entry) => entry.label);
      return {
        perStop: spending.perStop.map((stop) => ({ place: stop.placeId, perPersonVnd: stop.perPersonVnd })),
        perPersonVnd: spending.perPersonVnd,
        perPersonCost: spending.perPersonVnd === null ? null : Object.fromEntries(labels.map((label) => [label, spending.perPersonVnd])),
        partySize: spending.partySize,
        groupTotalVnd: spending.groupTotalVnd,
        perPersonLimitVnd: spending.perPersonLimitVnd,
        groupTotalLimitVnd: spending.groupTotalLimitVnd,
        issues: spending.issues
      };
    },

    validate_plan(args, ctx) {
      const { stops, issues } = stopsFrom(args);
      if (!stops) return { valid: false, issues };
      const found = validatePlan({ plan: { stops }, budget: sessionBudget(ctx), userId: ctx.userId, groupId: ctx.groupId ?? null });
      return { valid: found.length === 0, issues: found };
    }
  };

  return Object.freeze({
    // The code behind compute_cost, for the scheduler to check money while it
    // places stops. It is not a tool call: the model never reaches it, and the
    // agent still logs the compute_cost call on the plan it returns.
    spendingOf(stops, ctx) {
      return computeSpending({ stops, data, budget: sessionBudget(ctx) });
    },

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
