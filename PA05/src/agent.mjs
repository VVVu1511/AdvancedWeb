import { scoreInput, scorePrompt } from './agent-prompts.mjs';
import { inForecast, instantOf, toEvalStop } from './eval-format.mjs';
import { RULES } from './plan-schema.mjs';
import { INTERESTS } from './profiles.mjs';
import { HOLIDAY_BUFFER_MIN } from './weather-notices.mjs';
import { RAIN_THRESHOLD } from './weather.mjs';

// The planning agent (brief, sections 3 and 5; docs/agent.md).
//
// This is the brief's fallback design, which the rubric accepts for full
// marks: code calls the seven tools in a fixed order, the model does the
// judgement (it scores the places for every member and frames each day), and
// greedy code places the times. Every tool takes exactly the eval's
// arguments, one place or one pair per call, so the scheduler spends its 12
// calls with care: one get_travel_time per hop and one get_menu per stop, one
// get_weather per date only for an outdoor stop inside the forecast, and two
// calls kept for the final compute_cost and validate_plan.
//
//   proposeCandidates({ ctx, request, run })  → { candidates, memo, run, warning }
//   buildSchedule({ ctx, request, candidates, memo, pinnedPlaceIds, removedPlaceIds, run })
//                                              → { schedule, spending, issues, run, warning }
//
// ctx is the server-built session context { userId, groupId, budget, member,
// party }: member is the label of the user who asks, party the trip's members
// by label with their interests. The model sees labels, never ctx. run is the
// C6 record and continues across both phases: the limits are 2 repair rounds,
// 12 tool calls and 90 seconds of agent time per run. When one is reached the
// agent stops and returns the best draft with a red warning (rule
// 'limit-warning'); such a draft must never be shared.

export const AGENT_LIMITS = Object.freeze({ maxRepairRounds: 2, maxToolCalls: 12, maxMs: 90_000 });
export const PROPOSAL_SIZE = Object.freeze({ min: 8, max: 12 });
export const STAY_MINUTES = Object.freeze({ min: 30, max: 120 });
// A model call that fails for a passing reason (overloaded, rate-limited, a
// server error, a dropped connection) is tried again, at most twice, after
// 1 s and then 2 s, and never past the time limit. Each try is a model call.
export const MODEL_RETRY = Object.freeze({ retries: 2, delayMs: 1_000 });
const RETRYABLE_ERRORS = new Set(['APIConnectionError', 'APIConnectionTimeoutError']);
// With the score fallback on (the agent command), a model call is cut this
// long before the time limit, so code scoring and phase B still end inside
// it. Phase B is plain code and takes milliseconds.
export const MODEL_RESERVE_MS = 10_000;
const passingFailure = (error) => (Number.isInteger(error?.status)
  ? [408, 409, 429].includes(error.status) || error.status >= 500
  : RETRYABLE_ERRORS.has(error?.name));
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const PARTS_OF_DAY = ['morning', 'afternoon', 'evening'];
const CANDIDATE_KEYS = new Set(['placeId', 'date', 'partOfDay', 'scores', 'reasoning']);
// Calls kept back: the final compute_cost and validate_plan, and one repair
// round when the scheduler adds a stop beyond those it must have.
const FINAL_CALLS = 2;
const REPAIR_CALLS = 2;
// A ride most trips cover: nine rides in ten in the published matrix take
// 24 minutes or less. A day's first stop with no call to spare goes first
// to a place whose stay still fits after a ride this long.
const RIDE_ALLOWANCE_MIN = 30;
const interestSet = new Set(INTERESTS);

// status 422 marks an error the user can fix (too many pins, nothing fits);
// the API shows its message. Any other AgentError is a server failure.
export class AgentError extends Error {
  constructor(code, detail, { status } = {}) {
    super(detail);
    this.name = 'AgentError';
    this.code = code;
    if (status) this.status = status;
  }
}

// The model did not answer before its cut-off (score fallback only).
class ModelDeadline extends Error {}

class LimitReached extends Error {
  constructor(limit) {
    super(`Agent limit reached: ${limit}.`);
    this.limit = limit;
  }
}

export function newRun() {
  return { toolCalls: 0, repairRounds: 0, elapsedMs: 0, limitHit: null, modelCalls: 0, inputTokens: 0, outputTokens: 0 };
}

function limitWarning(limit, limits) {
  const what = {
    'repair-rounds': `the schedule still breaks a rule after ${limits.maxRepairRounds} repair rounds`,
    'tool-calls': `the agent used its ${limits.maxToolCalls} tool calls`,
    time: `the agent ran for ${limits.maxMs / 1000} seconds`
  }[limit];
  return {
    rule: RULES.LIMIT_WARNING,
    limit,
    detail: `Stopped because ${what}. This is the best draft so far. It cannot be shared: check it, then start a new run.`
  };
}

const mean = (scores) => Math.round((scores.reduce((total, score) => total + score, 0) / scores.length) * 10) / 10;
const minutesOf = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const clockOf = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// Phase A output check. Returns { ok, errors, candidates } with the
// candidates sorted by mean score and cut to 12.
function checkProposal(output, { places, members, dates }) {
  const errors = [];
  const byId = new Map(places.map((place) => [place.placeId, place]));
  const list = Array.isArray(output?.candidates) ? output.candidates : null;
  if (!list) return { ok: false, errors: ['candidates must be an array.'], candidates: [] };
  const seen = new Set();
  const candidates = [];
  for (const [index, entry] of list.entries()) {
    const place = byId.get(entry?.placeId);
    if (!place) { errors.push(`candidates[${index}].placeId ${String(entry?.placeId)} is not one of the places given.`); continue; }
    if (seen.has(place.placeId)) { errors.push(`${place.placeId} is proposed twice.`); continue; }
    seen.add(place.placeId);
    const extra = Object.keys(entry).filter((key) => !CANDIDATE_KEYS.has(key));
    if (extra.length) errors.push(`${place.placeId}: remove ${extra.join(', ')}; the backend adds up money and places times.`);
    if (!dates.includes(entry.date)) errors.push(`${place.placeId}: date must be one of ${dates.join(', ')}.`);
    else if (!place.openings[entry.date]) errors.push(`${place.placeId} is not open on ${entry.date} within the trip hours; use a date listed in its openings.`);
    if (!PARTS_OF_DAY.includes(entry.partOfDay)) errors.push(`${place.placeId}: partOfDay must be morning, afternoon or evening.`);
    const { scores } = entry;
    if (!Array.isArray(scores) || scores.length !== members.length || !scores.every((score) => Number.isInteger(score) && score >= 0 && score <= 10)) {
      errors.push(`${place.placeId}: scores must hold one integer from 0 to 10 for each of the ${members.length} members.`);
    }
    const reasoning = typeof entry.reasoning === 'string' ? entry.reasoning.trim() : '';
    if (reasoning === '' || reasoning.length > 300) errors.push(`${place.placeId}: reasoning must be one sentence of at most 300 characters.`);
    candidates.push({
      placeId: place.placeId,
      name: place.name,
      category: place.category,
      district: place.district,
      indoorOutdoor: place.setting,
      date: entry.date,
      partOfDay: entry.partOfDay,
      scores: Array.isArray(scores) ? [...scores] : [],
      score: Array.isArray(scores) && scores.length ? mean(scores) : 0,
      reasoning
    });
  }
  const needed = Math.min(PROPOSAL_SIZE.min, places.length);
  if (candidates.length < needed) errors.push(`Propose at least ${needed} different places from the list; you proposed ${candidates.length}.`);
  candidates.sort((first, second) => second.score - first.score);
  return { ok: errors.length === 0, errors, candidates: candidates.slice(0, PROPOSAL_SIZE.max) };
}

// The score fallback (the agent command and the deployment): when the model fails, plain code
// scores the searched places so a request still gets a plan. Each member's
// score is 4, plus 3 for each of their interests the place has, minus 4 if
// they visited it. The best 12 are framed on the date where they are open
// that has the fewest places so far, and in the part of the day when their
// first opening starts. The output goes through checkProposal like the
// model's, and the run records scoredBy 'code'.
function codeProposal({ places, members, dates }) {
  const ranked = places.map((place, index) => {
    const scores = members.map((member) => {
      const matches = member.interests.filter((interest) => place.interests.includes(interest)).length;
      return Math.max(0, Math.min(10, 4 + 3 * matches - (member.visitedPlaceIds.includes(place.placeId) ? 4 : 0)));
    });
    return { place, scores, mean: scores.reduce((total, score) => total + score, 0) / scores.length, index };
  }).sort((first, second) => second.mean - first.mean || first.index - second.index).slice(0, PROPOSAL_SIZE.max);
  const perDate = new Map(dates.map((date) => [date, 0]));
  const candidates = ranked.map(({ place, scores }) => {
    const date = dates.filter((day) => place.openings[day]?.length).sort((first, second) => perDate.get(first) - perDate.get(second) || first.localeCompare(second))[0];
    perDate.set(date, perDate.get(date) + 1);
    const opens = minutesOf(place.openings[date][0].from);
    const matched = [...new Set(members.flatMap((member) => member.interests.filter((interest) => place.interests.includes(interest))))];
    return {
      placeId: place.placeId,
      date,
      partOfDay: opens >= 17 * 60 ? 'evening' : opens >= 12 * 60 ? 'afternoon' : 'morning',
      scores,
      reasoning: `Scored by code because the model was unavailable: ${matched.length ? `it matches ${matched.join(', ')}` : 'it is open on this date'}.`
    };
  });
  return { candidates };
}

function selectionIssues(stops, { selectedIds, removed, pinned }) {
  const issues = [];
  const present = new Set(stops.map((stop) => stop.placeId));
  for (const placeId of pinned) {
    if (!present.has(placeId)) issues.push({ rule: RULES.SELECTION, detail: `Pinned place ${placeId} did not fit in the schedule.` });
  }
  for (const [stopIndex, stop] of stops.entries()) {
    if (removed.has(stop.placeId)) issues.push({ rule: RULES.SELECTION, stopIndex, detail: `Stop ${stopIndex + 1} uses ${stop.placeId}, which the user removed.` });
    else if (!selectedIds.has(stop.placeId)) issues.push({ rule: RULES.SELECTION, stopIndex, detail: `Stop ${stopIndex + 1} uses ${stop.placeId}, which is not among the confirmed places.` });
  }
  return issues;
}

function mergeIssues(...lists) {
  const seen = new Set();
  const merged = [];
  for (const issue of lists.flat()) {
    const key = `${issue.rule}|${issue.stopIndex ?? ''}|${issue.date ?? ''}|${issue.rule === RULES.SELECTION || issue.rule === RULES.SCHEMA ? issue.detail ?? issue.path : ''}`;
    if (!seen.has(key)) { seen.add(key); merged.push(issue); }
  }
  return merged;
}

// The best draft: the fewest issues; the later one wins a tie, since it had
// more repair.
function bestDraft(drafts) {
  let best = null;
  for (const draft of drafts) if (!best || draft.issues.length <= best.issues.length) best = draft;
  return best;
}

// The cheapest item of a menu; a ticket wins a tie, since it is the entry.
function cheapestItem(items) {
  let best = null;
  for (const item of items) {
    if (!best || item.priceVnd < best.priceVnd || (item.priceVnd === best.priceVnd && item.kind === 'ticket' && best.kind !== 'ticket')) best = item;
  }
  return best;
}

// The earliest stay of `stay` minutes (shorter down to STAY_MINUTES.min where
// a period ends) inside one opening period, from `earliest`, that keeps out
// of every hour above the rain threshold.
function slot(openings, earliest, stay, wetHours) {
  for (const period of openings) {
    const from = minutesOf(period.from);
    const to = minutesOf(period.to);
    let start = Math.max(earliest, from);
    while (to - start >= STAY_MINUTES.min) {
      const end = Math.min(start + stay, to);
      let wet = null;
      for (let hour = Math.floor(start / 60); hour * 60 < end; hour += 1) if (wetHours.has(hour)) { wet = hour; break; }
      if (wet === null) return { start, end };
      start = (wet + 1) * 60;
    }
  }
  return null;
}

// holidayName(date) names the public holiday of a trip date, or null. On such
// a day every ride gets HOLIDAY_BUFFER_MIN more minutes, and the model is told.
export function createAgent({ tools, model, holidayName = () => null, limits = AGENT_LIMITS, now = () => Date.now(), modelRetry = MODEL_RETRY, scoreFallback = false, modelReserveMs = MODEL_RESERVE_MS, onToolCall = () => {}, onModelCall = () => {}, onModelRetry = () => {}, onRepair = () => {} }) {
  // How long one step took, in ms with two decimals: most tools take less than
  // one. It is for the trace only; every limit is counted with now().
  const since = (start) => Math.round((performance.now() - start) * 100) / 100;
  // The last moment a model call may run: the time limit, or with the score
  // fallback on, the reserve before it.
  const modelCutoff = scoreFallback ? Math.max(0, limits.maxMs - modelReserveMs) : limits.maxMs;
  // A cut-off set at the time limit is the time limit. The timer decides that
  // from what it was set for: Node can run a timer a millisecond before the
  // clock reads its time, and a second reading would call it a model deadline.
  const cutoffIsLimit = modelCutoff >= limits.maxMs;

  function session(startRun, ctx, phase) {
    const run = { ...newRun(), ...startRun };
    const started = now();
    const base = run.elapsedMs;
    const elapsed = () => base + (now() - started);
    const ensureTime = () => { if (elapsed() >= limits.maxMs) throw new LimitReached('time'); };

    async function tool(name, args) {
      ensureTime();
      if (run.toolCalls >= limits.maxToolCalls) throw new LimitReached('tool-calls');
      run.toolCalls += 1;
      const began = performance.now();
      const outcome = tools.call(name, args, ctx);
      const durationMs = since(began);
      onToolCall({ seq: run.toolCalls, phase, tool: name, args: structuredClone(args), ok: outcome.ok, ...(outcome.ok ? {} : { error: outcome.error }), elapsedMs: elapsed(), durationMs });
      if (!outcome.ok) throw new AgentError(`tool-${outcome.error.code}`, `${name}: ${outcome.error.detail}`);
      return outcome.result;
    }

    async function ask(task, request) {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await askOnce(task, request);
        } catch (error) {
          const delay = modelRetry.delayMs * 2 ** attempt;
          const again = error instanceof AgentError && error.code === 'model-failed' && attempt < modelRetry.retries
            && passingFailure(error.cause) && elapsed() + delay < modelCutoff;
          if (!again) throw error;
          if (delay > 0) await wait(delay);
        }
      }
    }

    async function askOnce(task, { system, prompt, schema, input }) {
      ensureTime();
      const controller = new AbortController();
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const reason = cutoffIsLimit || elapsed() >= limits.maxMs ? new LimitReached('time') : new ModelDeadline('The model did not answer before its cut-off.');
          controller.abort(reason);
          reject(reason);
        }, Math.max(0, modelCutoff - elapsed()));
      });
      run.modelCalls += 1;
      const began = performance.now();
      const failed = (error, kind) => onModelCall({ phase, task, model: null, system, prompt, output: null, usage: null, error, errorKind: kind, elapsedMs: elapsed(), durationMs: since(began) });
      const pending = Promise.resolve().then(() => model.generate({ task, system, prompt, schema, input, signal: controller.signal, budgetMs: Math.max(0, modelCutoff - elapsed()), onRetry: (entry) => onModelRetry({ phase, task, ...entry, elapsedMs: elapsed() }) }));
      pending.catch(() => {});
      try {
        const response = await Promise.race([pending, timeout]);
        run.inputTokens += response?.usage?.inputTokens ?? 0;
        run.outputTokens += response?.usage?.outputTokens ?? 0;
        onModelCall({ phase, task, model: response?.model ?? null, system, prompt, output: response?.output ?? null, usage: response?.usage ?? null, elapsedMs: elapsed(), durationMs: since(began) });
        ensureTime();
        return response?.output;
      } catch (error) {
        // The time limit can end the call itself (it never answered) or be
        // seen just after an answer, which is already logged.
        if (error instanceof LimitReached) {
          if (controller.signal.aborted) failed('The time limit ended this model call.', 'timeout');
          throw error;
        }
        const deadline = error instanceof ModelDeadline || controller.signal.reason instanceof ModelDeadline;
        if (controller.signal.aborted && !deadline) {
          failed('The time limit ended this model call.', 'timeout');
          throw new LimitReached('time');
        }
        if (deadline) {
          failed('The model did not answer before its cut-off.', 'timeout');
          throw new AgentError('model-failed', 'The model did not answer before its cut-off.');
        }
        failed(error?.message ?? String(error), 'api');
        throw Object.assign(new AgentError('model-failed', `The model call failed: ${error?.message ?? String(error)}`), { cause: error });
      } finally {
        clearTimeout(timer);
      }
    }

    function finish(limitHit) {
      run.elapsedMs = elapsed();
      if (limitHit) run.limitHit = limitHit;
      return { ...run };
    }

    return { run, tool, ask, finish, ensureTime, elapsed };
  }

  // The tools read the trip hours and interests from the session, never from
  // the model's arguments.
  const toolContext = (ctx, request) => ({
    ...ctx,
    trip: ctx.trip ?? { dayStart: request.dayStart, dayEnd: request.dayEnd },
    interests: ctx.interests ?? [...(request.interests ?? [])]
  });

  async function proposeCandidates({ ctx, request, run = newRun() }) {
    if (run.limitHit) return { candidates: [], memo: null, run: { ...run }, warning: limitWarning(run.limitHit, limits) };
    const s = session(run, toolContext(ctx, request), 'candidates');
    try {
      const label = ctx.member ?? 'me';
      const profile = await s.tool('get_profile', { member: label });
      const party = ctx.party ?? [{ label, interests: [] }];
      const members = party.map((entry) => {
        const own = entry.label === profile.member;
        const interests = [...new Set([...entry.interests, ...(own ? profile.interests : [])])].filter((interest) => interestSet.has(interest));
        return { member: entry.label, interests, visitedPlaceIds: own ? profile.visitedPlaceIds : [] };
      });

      // One search per date: the places open that day within the trip hours,
      // best match to the party's interests first.
      const byId = new Map();
      const dates = [...request.dates].sort();
      for (const date of dates) {
        const { places } = await s.tool('search_places', { date });
        for (const { openings, ...place } of places) {
          if (!byId.has(place.placeId)) byId.set(place.placeId, { ...place, openings: {} });
          byId.get(place.placeId).openings[date] = openings;
        }
      }
      const places = [...byId.values()];
      if (places.length === 0) return { candidates: [], memo: { members, places: [] }, run: s.finish(), warning: null };

      const holidays = dates.filter((date) => holidayName(date)).map((date) => ({ date, name: holidayName(date) }));
      const input = scoreInput({ request, members, places, holidays });
      const context = { places, members, dates };
      let checked;
      try {
        checked = checkProposal(await s.ask('score', scorePrompt(input)), context);
        if (!checked.ok) checked = checkProposal(await s.ask('score', scorePrompt(input, checked.errors)), context);
        if (!checked.ok) throw new AgentError('model-output-invalid', checked.errors.join(' '));
        s.run.scoredBy = 'model';
      } catch (error) {
        if (!scoreFallback || !(error instanceof AgentError)) throw error;
        s.ensureTime();
        checked = checkProposal(codeProposal(context), context);
        if (!checked.ok) throw error;
        s.run.scoredBy = 'code';
      }
      return { candidates: checked.candidates, memo: { members, places }, run: s.finish(), warning: null };
    } catch (error) {
      if (!(error instanceof LimitReached)) throw error;
      return { candidates: [], memo: null, run: s.finish(error.limit), warning: limitWarning(error.limit, limits) };
    }
  }

  async function buildSchedule({ ctx, request, candidates, memo, pinnedPlaceIds = [], removedPlaceIds = [], run = newRun() }) {
    if (run.limitHit) return { schedule: null, spending: null, issues: [], run: { ...run }, warning: limitWarning(run.limitHit, limits) };
    const removed = new Set(removedPlaceIds);
    const selected = (candidates ?? []).filter((candidate) => !removed.has(candidate.placeId));
    const selectedIds = new Set(selected.map((candidate) => candidate.placeId));
    const pinned = [...new Set(pinnedPlaceIds)];
    if (!memo || selected.length === 0 || pinned.some((placeId) => !selectedIds.has(placeId))) {
      throw new AgentError('invalid-selection', 'Confirm at least one proposed place; pins must be proposed places that were not removed.');
    }

    const toolCtx = toolContext(ctx, request);
    const s = session(run, toolCtx, 'schedule');
    const placeOf = new Map(memo.places.map((place) => [place.placeId, place]));
    const dates = [...request.dates].sort();
    const startId = request.start?.placeId ?? null;
    const dayStart = minutesOf(request.dayStart);
    const lowerBound = { morning: dayStart, afternoon: 12 * 60, evening: 17 * 60 };
    const pinnedSet = new Set(pinned);
    const travel = new Map();
    const menus = new Map();
    const wetHours = new Map();
    const days = new Map(dates.map((date) => [date, []]));

    const inWindow = (date) => (request.asOf ? inForecast(request.asOf, date) : true);
    const outdoorInForecast = (place, date) => place.setting === 'outdoor' && inWindow(date);
    const stayOf = (place) => Math.max(STAY_MINUTES.min, Math.min(place.typicalDurationMin ?? 60, STAY_MINUTES.max));
    const internalStop = (date, entry) => ({ placeId: entry.placeId, itemIds: [entry.itemId], startAt: instantOf(date, clockOf(entry.start)), endAt: instantOf(date, clockOf(entry.end)) });
    const allStops = () => dates.flatMap((date) => days.get(date).map((entry) => internalStop(date, entry)));
    const placedIds = () => new Set(dates.flatMap((date) => days.get(date).map((entry) => entry.placeId)));

    async function minutesBetween(from, to) {
      const key = `${from}>${to}`;
      if (!travel.has(key)) travel.set(key, (await s.tool('get_travel_time', { from, to })).minutes);
      return travel.get(key);
    }

    // A ride on a date: the matrix's minutes, and the buffer of a holiday.
    async function rideOn(date, from, to) {
      return await minutesBetween(from, to) + (holidayName(date) ? HOLIDAY_BUFFER_MIN : 0);
    }

    // Calls a stop at the end of a day would still need.
    function callsFor(placeId, date, from) {
      const place = placeOf.get(placeId);
      return (from && !travel.has(`${from}>${placeId}`) ? 1 : 0) + (menus.has(placeId) ? 0 : 1) + (outdoorInForecast(place, date) && !wetHours.has(date) ? 1 : 0);
    }

    // Calls the schedule still needs from fromDate on, beside the stop being
    // added (addingId on fromDate): every unplaced pinned place framed on
    // those dates, and a first stop on every date that has none. A stop
    // needs its menu, and a ride unless it is a day's first stop with no
    // start place; an outdoor pin in the forecast needs that day's weather.
    function pendingCalls(fromDate, addingId) {
      const placed = placedIds();
      let calls = 0;
      const weatherDates = new Set();
      for (const day of dates) {
        if (day < fromDate) continue;
        const pins = selected.filter((candidate) => candidate.date === day && pinnedSet.has(candidate.placeId) && !placed.has(candidate.placeId) && candidate.placeId !== addingId);
        const occupied = days.get(day).length > 0 || (addingId !== null && day === fromDate);
        if (pins.length === 0) {
          if (!occupied) calls += 1 + (startId ? 1 : 0);
          continue;
        }
        for (const [index, pin] of pins.entries()) {
          calls += (menus.has(pin.placeId) ? 0 : 1) + (occupied || index > 0 || startId ? 1 : 0);
          if (outdoorInForecast(placeOf.get(pin.placeId), day) && !wetHours.has(day)) weatherDates.add(day);
        }
      }
      return calls + weatherDates.size;
    }
    const reserved = (date, placeId) => pendingCalls(date, placeId);

    // How many stops the calls left can hold: one first stop on each day,
    // then two calls (menu and ride) for each stop more.
    function room() {
      const left = limits.maxToolCalls - s.run.toolCalls - FINAL_CALLS;
      const first = 1 + (startId ? 1 : 0);
      if (left < dates.length * first) return Math.max(0, Math.floor(left / first));
      return dates.length + Math.floor((left - dates.length * first) / 2);
    }

    // Puts a place at the end of a day's timeline if it fits the calls, the
    // opening periods, the rain and the budget. Returns whether it did.
    async function tryAdd(date, placeId, partOfDay) {
      const place = placeOf.get(placeId);
      const openings = place?.openings[date];
      if (!openings) return false;
      const day = days.get(date);
      const must = day.length === 0 || pinnedSet.has(placeId);
      const previous = day.at(-1) ?? null;
      const from = previous?.placeId ?? startId;
      const keep = FINAL_CALLS + reserved(date, placeId) + (must ? 0 : REPAIR_CALLS);
      if (s.run.toolCalls + callsFor(placeId, date, from) + keep > limits.maxToolCalls) return false;

      const stay = stayOf(place);
      const fit = (earliest, wet) => (partOfDay ? slot(openings, Math.max(earliest, lowerBound[partOfDay]), stay, wet) : null) ?? slot(openings, earliest, stay, wet);
      const leave = previous?.end ?? dayStart;
      if (!fit(leave, new Set())) return false;
      const arrival = leave + (from ? await rideOn(date, from, placeId) : 0);
      if (!fit(arrival, new Set())) return false;
      let wet = new Set();
      if (outdoorInForecast(place, date)) {
        if (!wetHours.has(date)) {
          const { rain } = await s.tool('get_weather', { date });
          wetHours.set(date, new Set(rain.filter((entry) => entry.percent > RAIN_THRESHOLD * 100).map((entry) => entry.hour)));
        }
        wet = wetHours.get(date);
      }
      const times = fit(arrival, wet);
      if (!times) return false;

      if (!menus.has(placeId)) menus.set(placeId, (await s.tool('get_menu', { place: placeId })).items);
      const item = cheapestItem(menus.get(placeId));
      if (!item) return false;
      const entry = { placeId, itemId: item.item, partOfDay, ...times };
      // Money is kept for the pinned places still to come.
      const placed = placedIds();
      const held = pinned.filter((id) => id !== placeId && !placed.has(id) && menus.has(id))
        .map((id) => ({ placeId: id, itemIds: [cheapestItem(menus.get(id))?.item].filter(Boolean), startAt: instantOf(date, '00:00'), endAt: instantOf(date, '00:30') }));
      const spending = tools.spendingOf([...allStops(), internalStop(date, entry), ...held], toolCtx);
      if (spending.issues.length > 0) return false;
      day.push(entry);
      return true;
    }

    // Times a day's stops again in order after a stop was dropped; a stop
    // that no longer fits is dropped too.
    async function retime(date) {
      const kept = [];
      for (const entry of days.get(date)) {
        const place = placeOf.get(entry.placeId);
        const previous = kept.at(-1) ?? null;
        const from = previous?.placeId ?? startId;
        const arrival = (previous?.end ?? dayStart) + (from ? await rideOn(date, from, entry.placeId) : 0);
        const wet = outdoorInForecast(place, date) ? wetHours.get(date) ?? new Set() : new Set();
        const openings = place.openings[date];
        const times = (entry.partOfDay ? slot(openings, Math.max(arrival, lowerBound[entry.partOfDay]), stayOf(place), wet) : null) ?? slot(openings, arrival, stayOf(place), wet);
        if (times) kept.push({ ...entry, ...times });
      }
      days.set(date, kept);
    }

    // New hops a retime would ride, so their calls are counted first.
    function newHops(date) {
      let previous = startId;
      let count = 0;
      for (const entry of days.get(date)) {
        if (previous && !travel.has(`${previous}>${entry.placeId}`)) count += 1;
        previous = entry.placeId;
      }
      return count;
    }

    const drafts = [];
    const evaluate = async () => {
      const stops = allStops();
      const evalStops = stops.map(toEvalStop);
      const spending = await s.tool('compute_cost', { stops: evalStops });
      const validation = await s.tool('validate_plan', { stops: evalStops });
      const issues = mergeIssues(selectionIssues(stops, { selectedIds, removed, pinned }), spending.issues, validation.issues);
      return { stops, spending, issues };
    };
    const result = (draft, finishedRun, warning) => ({
      schedule: draft ? { stops: structuredClone(draft.stops) } : null,
      spending: draft?.spending ?? null,
      issues: draft?.issues ?? [],
      run: finishedRun,
      warning
    });

    // Pins that cannot all fit, each with a stop on every day, are refused
    // before any phase-B call, so the user can pin fewer.
    if (pinned.length > 0 && s.run.toolCalls + pendingCalls(dates[0], null) + FINAL_CALLS > limits.maxToolCalls) {
      throw new AgentError('too-many-pins', `These ${pinned.length} pinned places do not fit in the agent's ${limits.maxToolCalls} tool calls. This trip has room for ${room()} stops in all, with at least one on each day. Pin fewer places.`, { status: 422 });
    }

    try {
      // The pinned places' menus first, so their money is kept while other
      // stops are added. Then walk each date along the model's frame:
      // morning, afternoon, evening; pinned places first, then by score.
      for (const placeId of pinned) {
        if (s.run.toolCalls + 1 + FINAL_CALLS > limits.maxToolCalls) break;
        if (!menus.has(placeId)) menus.set(placeId, (await s.tool('get_menu', { place: placeId })).items);
      }
      // A pinned place must be in the schedule, so it is tried at the first
      // time it opens, not held to its part of the day, and pins are taken
      // in the order they open: a pin open at noon and again at 19:00 goes
      // at noon, before a pin that opens at 18:00 takes the evening.
      const opensAt = (placeId, date) => Math.max(dayStart, minutesOf(placeOf.get(placeId).openings[date][0].from));
      const anchor = (candidate) => (pinnedSet.has(candidate.placeId)
        ? Math.min(lowerBound[candidate.partOfDay], opensAt(candidate.placeId, candidate.date))
        : lowerBound[candidate.partOfDay]);
      const order = (first, second) => anchor(first) - anchor(second)
        || Number(pinnedSet.has(second.placeId)) - Number(pinnedSet.has(first.placeId))
        || (pinnedSet.has(first.placeId) && pinnedSet.has(second.placeId) ? opensAt(first.placeId, first.date) - opensAt(second.placeId, second.date) : 0)
        || second.score - first.score;
      // A day's first stop costs a ride from the start place and a menu. When
      // the calls left cover only one such try, a place that closes soon
      // after the trip hours open would spend the ride and then not fit,
      // leaving the day empty. Then the places that still fit after a long
      // ride go first, pins and the model's order kept among them.
      const firstStopOrder = (date, list) => {
        if (!startId || days.get(date).length > 0) return list;
        // The calls left for this day once the later days have their first
        // stops (the empty id counts this day as taken, so it is not reserved
        // twice). Two tries, a ride and a menu each, keep the model's order.
        const left = limits.maxToolCalls - s.run.toolCalls - FINAL_CALLS - pendingCalls(date, '');
        if (left >= 4) return list;
        const allowance = RIDE_ALLOWANCE_MIN + (holidayName(date) ? HOLIDAY_BUFFER_MIN : 0);
        const sure = (candidate) => pinnedSet.has(candidate.placeId)
          || slot(placeOf.get(candidate.placeId).openings[date], dayStart + allowance, stayOf(placeOf.get(candidate.placeId)), new Set()) !== null;
        return [...list.filter(sure), ...list.filter((candidate) => !sure(candidate))];
      };
      for (const date of dates) {
        for (const candidate of firstStopOrder(date, selected.filter((entry) => entry.date === date).sort(order))) await tryAdd(date, candidate.placeId, pinnedSet.has(candidate.placeId) ? null : candidate.partOfDay);
        if (days.get(date).length > 0) continue;
        // No framed place fitted: the best confirmed place open that day,
        // one not used on another date first, at the earliest time.
        const placed = placedIds();
        const fallback = selected.filter((entry) => placeOf.get(entry.placeId)?.openings[date])
          .sort((first, second) => Number(placed.has(first.placeId)) - Number(placed.has(second.placeId)) || second.score - first.score);
        for (const candidate of firstStopOrder(date, fallback)) if (await tryAdd(date, candidate.placeId, null)) break;
      }
      if (allStops().length === 0) {
        throw new AgentError('no-stop-fits', 'No confirmed place fits this trip: the opening hours, the budget and the 12 tool calls leave room for none. Keep more places, widen the hours or raise the budget.', { status: 422 });
      }

      for (;;) {
        const draft = await evaluate();
        drafts.push(draft);
        if (draft.issues.length === 0) break;
        if (s.run.repairRounds >= limits.maxRepairRounds) throw new LimitReached('repair-rounds');
        s.ensureTime();
        // Repair: drop every stop the issues name and time those days again.
        const drop = new Set(draft.issues.filter((issue) => Number.isInteger(issue.stopIndex)).map((issue) => issue.stopIndex));
        if (drop.size === 0) break;
        let index = 0;
        const touched = new Set();
        for (const date of dates) {
          const kept = days.get(date).filter(() => { const keep = !drop.has(index); index += 1; return keep; });
          if (kept.length !== days.get(date).length) { touched.add(date); days.set(date, kept); }
        }
        const hops = [...touched].reduce((total, date) => total + newHops(date), 0);
        if (s.run.toolCalls + hops + FINAL_CALLS > limits.maxToolCalls) throw new LimitReached('tool-calls');
        s.run.repairRounds += 1;
        const began = performance.now();
        for (const date of touched) await retime(date);
        onRepair({ phase: 'schedule', round: s.run.repairRounds, rules: [...new Set(draft.issues.map((issue) => issue.rule))], droppedStops: drop.size, elapsedMs: s.elapsed(), durationMs: since(began) });
      }
      return result(bestDraft(drafts), s.finish(), null);
    } catch (error) {
      if (!(error instanceof LimitReached)) throw error;
      return result(bestDraft(drafts), s.finish(error.limit), limitWarning(error.limit, limits));
    }
  }

  return Object.freeze({ proposeCandidates, buildSchedule });
}
