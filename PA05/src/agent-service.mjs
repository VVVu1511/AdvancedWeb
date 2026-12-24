import { randomUUID } from 'node:crypto';
import { AGENT_LIMITS, AgentError, createAgent, PROPOSAL_SIZE } from './agent.mjs';
import { createTools } from './agent-tools.mjs';
import { RULES } from './plan-schema.mjs';
import { costUsd } from './model-prices.mjs';
import { INTERESTS } from './profiles.mjs';
import { createPlanValidator } from './plan-validation.mjs';
import { validatePlanForSave } from './plan-validator.mjs';
import { requestIssues, validateTripRequest } from './trip-request.mjs';
import { formatVietnamInstant } from './vn-time.mjs';
import { emptyDayNotices, startedNotices, weatherNotices } from './weather-notices.mjs';

// The agent service (docs/contracts.md C11, docs/confirmation-contract.md).
//
//   POST /plans  { request: { dates, dayStart, dayEnd, interests?, start? },
//                  party: 'group', groupId? }   or   { request, party: 'solo', budgetVnd }
//
// runs phase A (get_profile, search_places for each date, then the model
// scores and frames the places) and stores a private draft in the
// confirmation API's draft store. When the owner confirms, the confirmation
// API calls buildSchedule, which runs phase B (code places the times) on the
// same draft with the counters carried over. validateForSave is the backend
// validator with the current weather, used by Save.
//
// The user comes from the authenticated session. The group and its caps come
// from the group store, so a request body can never set an owner, a group
// member or a cap. The server sets asOf, the day the plan is made in Vietnam,
// so the forecast window is never the client's. The model sees members by
// label (me, or m1, m2... in group order) with their interests, and place
// data only.

const problemBase = 'https://ai-travel-planner.example/problems/';
const bodyKeys = new Set(['request', 'party', 'groupId', 'budgetVnd', 'runId']);

function problem(status, type, detail, extra = {}, headers = {}) {
  return {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
    body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail, ...extra }
  };
}

// How many plans one account may start. The four test accounts are public
// (PA3.md) and every plan costs one model call, so the quota keeps the
// model bill bounded. A plan counts once it reaches the model, failed or not.
// The counts live in memory, so a restart clears them.
export const PLAN_QUOTA = Object.freeze([
  Object.freeze({ per: 'hour', max: 5, windowMs: 3_600_000 }),
  Object.freeze({ per: 'day', max: 20, windowMs: 86_400_000 })
]);

function createPlanQuota(windows, clock) {
  const started = new Map();
  const longest = Math.max(0, ...windows.map((window) => window.windowMs));
  return {
    // The first window that is full, with the seconds until it has room.
    exceeded(userId) {
      const at = clock();
      const times = (started.get(userId) ?? []).filter((time) => time > at - longest);
      started.set(userId, times);
      for (const window of windows) {
        const inside = times.filter((time) => time > at - window.windowMs);
        if (inside.length >= window.max) return { window, retryAfter: Math.ceil((inside[inside.length - window.max] + window.windowMs - at) / 1_000) };
      }
      return null;
    },
    record(userId) {
      started.set(userId, [...(started.get(userId) ?? []), clock()]);
    }
  };
}

// When the model fails or is still silent at this moment, code scores the
// places (scoreFallback), so a request still returns inside the 60 seconds of
// the service level objective (PA5.md).
export const WEB_MODEL_CUTOFF_MS = 45_000;
export const CODE_SCORED_NOTICE = 'The AI model gave no usable answer, so these places were scored by plain code from your interests. Start a new plan to try the model again.';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Phase A's candidates, as the draft stores them: the agent's fields plus the
// confirmation screen's timeOfDay.
function draftCandidate(candidate) {
  return { ...structuredClone(candidate), timeOfDay: candidate.partOfDay };
}

function agentCandidate({ timeOfDay, ...candidate }) {
  return candidate;
}

export function createAgentService({
  data,
  groups,
  drafts,
  profiles,
  runs = null,
  model,
  weather = () => null,
  createValidator = createPlanValidator,
  newId = randomUUID,
  now,
  limits,
  scoreFallback = false,
  planQuota = PLAN_QUOTA,
  today = () => formatVietnamInstant(Date.now()).slice(0, 10),
  log = () => {}
}) {
  if (!data || !groups || !drafts || !profiles || !model) throw new TypeError('The agent service needs data, groups, drafts, profiles and a model.');
  const currentWeather = typeof weather === 'function' ? weather : () => weather;
  const running = new Set();
  const quota = createPlanQuota(planQuota, now ?? Date.now);

  const groupMembers = (groupId, userId) => groups.view(groupId, userId)?.members.map((member) => member.userId) ?? null;

  // A run's lines in the trace (docs/pa5-contracts.md, E1). Every phase ends
  // with exactly one agent.finished, whatever happened in it.
  async function traced({ planId, phase, runBefore = null }, work) {
    const clock = now ?? Date.now;
    const began = clock();
    log({ planId, kind: 'started', phase });
    const finished = (outcome, run, extra = {}) => log({
      planId, kind: 'finished', phase, outcome,
      toolCalls: run?.toolCalls ?? null,
      repairRounds: run?.repairRounds ?? null,
      limitHit: run?.limitHit ?? null,
      elapsedMs: run?.elapsedMs ?? (runBefore?.elapsedMs ?? 0) + clock() - began,
      durationMs: clock() - began,
      ...(run?.scoredBy ? { scoredBy: run.scoredBy } : {}),
      ...extra
    });
    try {
      const result = await work();
      // Too few open places is answered 422: the user changes the trip.
      const tooFew = !result.run?.limitHit && result.candidates && result.candidates.length < PROPOSAL_SIZE.min;
      finished(result.run?.limitHit ? 'limit' : tooFew ? 'refused' : 'ok', result.run, tooFew ? { code: 'too-few-open-places' } : {});
      return result;
    } catch (error) {
      // status 422 marks something the user can change, not a failure.
      finished(error instanceof AgentError && error.status === 422 ? 'refused' : 'error', null, { code: error instanceof AgentError ? error.code : 'internal' });
      throw error;
    }
  }

  function finalValidation({ plan, data: savedData = data, budget, group, draft, stage }) {
    const began = performance.now();
    const issues = validatePlanForSave({ plan, data: savedData, weather: currentWeather(), budget, group, start: draft?.start ?? undefined });
    const all = !draft?.request || issues.some((issue) => issue.rule === RULES.SCHEMA) ? issues : [...requestIssues(plan, draft.request, savedData), ...issues];
    log({ planId: draft?.id ?? null, kind: 'validator', stage, ok: all.length === 0, rules: [...new Set(all.map((issue) => issue.rule))], issues: all.length, durationMs: Math.round((performance.now() - began) * 100) / 100 });
    return all;
  }

  const noticesFor = (request, run) => [...(run?.scoredBy === 'code' ? [CODE_SCORED_NOTICE] : []), ...startedNotices(request, formatVietnamInstant((now ?? Date.now)())), ...weatherNotices(request, currentWeather())];

  function agentFor({ planId, request }) {
    const forecast = currentWeather();
    const tools = createTools({ data, profiles, groupMembers, weather: forecast, validatePlan: createValidator({ data, weather: forecast, start: request.start ?? null, request }) });
    return createAgent({
      tools,
      model,
      limits,
      now,
      scoreFallback,
      modelReserveMs: Math.max(0, (limits?.maxMs ?? AGENT_LIMITS.maxMs) - WEB_MODEL_CUTOFF_MS),
      holidayName: (date) => forecast?.holidayName(date) ?? null,
      onToolCall: (entry) => log({ planId, kind: 'tool', ...entry }),
      onModelCall: ({ phase, task, model: modelName, usage, error, errorKind, elapsedMs, durationMs }) => log({ planId, kind: 'model', phase, task, model: modelName ?? model.name ?? null, usage, ...(error ? { error, errorKind } : {}), costUsd: costUsd(modelName, usage), elapsedMs, durationMs }),
      onModelRetry: (entry) => log({ planId, kind: 'model-retry', ...entry }),
      onRepair: (entry) => log({ planId, kind: 'repair', ...entry })
    });
  }

  // The budget of the trip, from the session's user and the group store.
  function budgetFor(userId, body) {
    if (body.party === 'solo') {
      if (body.groupId !== undefined) return { error: problem(422, 'invalid-plan-request', 'A solo plan has no groupId.') };
      return { budget: { kind: 'individual', amountVnd: body.budgetVnd }, groupId: null };
    }
    if (body.budgetVnd !== undefined) return { error: problem(422, 'invalid-plan-request', 'A group plan takes its caps from the group; budgetVnd is for solo plans.') };
    if (body.groupId !== undefined && (typeof body.groupId !== 'string' || !body.groupId)) return { error: problem(422, 'invalid-plan-request', 'groupId must be a group id.') };
    const memberOf = groups.groupsOf(userId);
    const group = body.groupId === undefined
      ? (memberOf.length === 1 ? memberOf[0] : null)
      : memberOf.find((candidate) => candidate.id === body.groupId) ?? null;
    if (!group) {
      if (body.groupId === undefined && memberOf.length > 1) return { error: problem(409, 'group-choice-required', `You belong to ${memberOf.length} groups. Send the groupId of the trip.`) };
      return { error: problem(404, 'group-not-found', 'You are not a member of that group.') };
    }
    const unset = group.members.filter((member) => !Number.isInteger(member.spendingCapVnd)).length;
    if (unset) return { error: problem(409, 'group-caps-missing', `${unset} member${unset === 1 ? ' has' : 's have'} not set a spending cap yet. Every member sets their own cap before the group plans.`) };
    return { budget: { kind: 'group', totalVnd: group.totalCapVnd, memberCapsVnd: group.members.map((member) => member.spendingCapVnd) }, groupId: group.id };
  }

  // The session's member label and the party by label, in group order, with
  // each member's own interests from their profile.
  function partyFor(userId, groupId) {
    const userIds = groupId ? groupMembers(groupId, userId) ?? [userId] : [userId];
    const party = userIds.map((memberId, index) => ({ label: groupId ? `m${index + 1}` : 'me', interests: profiles.get(memberId).interests }));
    return { member: party[userIds.indexOf(userId)].label, party };
  }

  async function startPlan(userId, body) {
    if (!isPlainObject(body)) return problem(422, 'invalid-plan-request', 'The body must be an object.');
    const unknown = Object.keys(body).filter((key) => !bodyKeys.has(key));
    if (unknown.length) return problem(422, 'invalid-plan-request', `Unknown field ${unknown[0]}. The owner, the group members and their caps come from your session and your group.`);
    if (body.party !== 'group' && body.party !== 'solo') return problem(422, 'invalid-plan-request', 'party must be "group" or "solo".');
    if (!isPlainObject(body.request)) return problem(422, 'invalid-plan-request', 'request must be an object.');
    if (Object.hasOwn(body.request, 'budget')) return problem(422, 'invalid-plan-request', 'The budget comes from your group caps or from budgetVnd, not from the request.');
    if (Object.hasOwn(body.request, 'asOf')) return problem(422, 'invalid-plan-request', 'asOf is set by the server: it is the day the plan is made.');
    // The form offers only the vocabulary's tags; a direct request may send
    // anything, so anything else is refused here, before a model call.
    const unknownInterests = Array.isArray(body.request.interests) ? body.request.interests.filter((interest) => !INTERESTS.includes(interest)) : [];
    if (unknownInterests.length) return problem(422, 'unknown-interest', `Unknown interest ${JSON.stringify(unknownInterests[0])}. Interests are tags: ${INTERESTS.join(', ')}.`);

    if (body.runId !== undefined && !runs?.usable(body.runId, userId, 'agent')) return problem(422, 'invalid-run', 'runId must be an open agent run of yours with no plan yet (POST /runs).');

    const found = budgetFor(userId, body);
    if (found.error) return found.error;
    const request = { ...structuredClone(body.request), budget: found.budget, asOf: today() };
    const checked = validateTripRequest(request, { data });
    if (!checked.ok) return problem(422, 'invalid-plan-request', checked.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '), { issues: checked.issues });

    if (running.has(userId)) return problem(409, 'plan-in-progress', 'Your previous plan request is still running. Wait for it to finish.');
    const full = quota.exceeded(userId);
    if (full) {
      const { window, retryAfter } = full;
      return problem(429, 'plan-quota-reached', `This account has started ${window.max} plans in the last ${window.per}, the most one account may. Try again in ${Math.ceil(retryAfter / 60)} minutes.`, { limit: window.per, max: window.max }, { 'retry-after': String(retryAfter) });
    }
    quota.record(userId);
    running.add(userId);
    try {
      // The run opened with the request gives the plan its id, so one id finds
      // every line from the opening to Save.
      const planId = body.runId ?? newId();
      const ctx = { userId, groupId: found.groupId, budget: found.budget, ...partyFor(userId, found.groupId) };
      let proposal;
      try {
        proposal = await traced({ planId, phase: 'candidates' }, () => agentFor({ planId, request }).proposeCandidates({ ctx, request }));
      } catch (error) {
        if (error instanceof AgentError) return problem(502, 'agent-failed', 'The agent could not propose places for this trip. Try again.', { code: error.code });
        throw error;
      }
      if (proposal.warning) return problem(503, 'agent-limit-reached', proposal.warning.detail, { rule: proposal.warning.rule, limit: proposal.warning.limit, run: proposal.run });
      if (proposal.candidates.length < PROPOSAL_SIZE.min) {
        return problem(422, 'too-few-open-places', `Only ${proposal.candidates.length} suitable places are open in this time window; ${PROPOSAL_SIZE.min} are needed. Widen the hours or add a day.`, { run: proposal.run });
      }
      const draft = {
        id: planId,
        ownerId: userId,
        groupId: found.groupId,
        phase: 'candidate-review',
        budget: found.budget,
        request,
        start: request.start ?? null,
        run: proposal.run,
        warning: null,
        notices: noticesFor(request, proposal.run),
        candidates: proposal.candidates.map(draftCandidate),
        agentMemo: proposal.memo
      };
      drafts.set(planId, draft);
      return {
        status: 201,
        headers: { 'content-type': 'application/json', location: `/plans/${encodeURIComponent(planId)}/candidates` },
        body: { planId, phase: draft.phase, run: structuredClone(draft.run), candidates: structuredClone(draft.candidates) }
      };
    } finally {
      running.delete(userId);
    }
  }

  return Object.freeze({
    async handle({ method, path, userId, body }) {
      if (method !== 'POST' || path !== '/plans') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in before planning a trip.');
      return startPlan(userId, body);
    },

    // The confirmation API's schedule callback (docs/confirmation-contract.md).
    async buildSchedule({ planId, ownerId, candidates, pinnedPlaceIds = [] }) {
      const draft = drafts.get(planId);
      if (!draft || draft.ownerId !== ownerId || !draft.agentMemo) throw new AgentError('invalid-selection', 'No owned draft from the agent exists.');
      const kept = new Set((candidates ?? []).map((candidate) => candidate.placeId));
      const proposed = draft.candidates.map(agentCandidate);
      const removedPlaceIds = proposed.filter((candidate) => !kept.has(candidate.placeId)).map((candidate) => candidate.placeId);
      const ctx = { userId: draft.ownerId, groupId: draft.groupId, budget: draft.budget, ...partyFor(draft.ownerId, draft.groupId) };
      const built = await traced({ planId, phase: 'schedule', runBefore: draft.run }, () => agentFor({ planId, request: draft.request }).buildSchedule({
        ctx,
        request: draft.request,
        candidates: proposed,
        memo: draft.agentMemo,
        pinnedPlaceIds,
        removedPlaceIds,
        run: draft.run
      }));
      if (!built.schedule) throw new AgentError('model-output-invalid', 'The agent produced no schedule.');
      // The backend validator on the schedule as the user will see it. Save
      // runs it again on what the user made of it.
      finalValidation({ plan: built.schedule, budget: draft.budget, group: null, draft, stage: 'schedule' });
      return { schedule: built.schedule, run: built.run, notices: [...emptyDayNotices(draft.request, built.schedule.stops), ...noticesFor(draft.request, built.run)] };
    },

    // Save's backend validation (contract C10) with the current forecast.
    // The request's rules (trip window, the ride from the start place, a stop
    // every day) are checked once the schedule has the right shape.
    validateForSave({ plan, data: savedData = data, budget, group, draft }) {
      return finalValidation({ plan, data: savedData, budget, group, draft, stage: 'save' });
    }
  });
}
