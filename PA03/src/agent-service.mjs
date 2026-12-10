import { randomUUID } from 'node:crypto';
import { AgentError, createAgent, PROPOSAL_SIZE } from './agent.mjs';
import { createTools } from './agent-tools.mjs';
import { RULES } from './plan-schema.mjs';
import { createPlanValidator } from './plan-validation.mjs';
import { validatePlanForSave } from './plan-validator.mjs';
import { tripWindowIssues, validateTripRequest } from './trip-request.mjs';

// The agent service (docs/contracts.md C11, docs/confirmation-contract.md).
//
//   POST /plans  { request: { dates, dayStart, dayEnd, interests?, start? },
//                  party: 'group', groupId? }   or   { request, party: 'solo', budgetVnd }
//
// runs phase A (get_profile, search_places, get_menu, then the model scores)
// and stores a private draft in the confirmation API's draft store. When the
// owner confirms, the confirmation API calls buildSchedule, which runs phase B
// on the same draft with the counters carried over. validateForSave is the
// backend validator with the current weather, used by Save.
//
// The user comes from the authenticated session. The group and its caps come
// from the group store, so a request body can never set an owner, a group
// member or a cap. The model sees interests and place data only.

const problemBase = 'https://ai-travel-planner.example/problems/';
const bodyKeys = new Set(['request', 'party', 'groupId', 'budgetVnd']);

function problem(status, type, detail, extra = {}) {
  return {
    status,
    headers: { 'content-type': 'application/problem+json' },
    body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail, ...extra }
  };
}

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
  model,
  weather = () => null,
  createValidator = createPlanValidator,
  newId = randomUUID,
  now,
  limits,
  log = () => {}
}) {
  if (!data || !groups || !drafts || !profiles || !model) throw new TypeError('The agent service needs data, groups, drafts, profiles and a model.');
  const currentWeather = typeof weather === 'function' ? weather : () => weather;
  const running = new Set();

  const groupMembers = (groupId, userId) => groups.view(groupId, userId)?.members.map((member) => member.userId) ?? null;

  function agentFor({ planId, start }) {
    const forecast = currentWeather();
    const tools = createTools({ data, profiles, groupMembers, weather: forecast, validatePlan: createValidator({ data, weather: forecast, start: start ?? null }) });
    return createAgent({
      tools,
      model,
      limits,
      now,
      onToolCall: (entry) => log({ planId, kind: 'tool', ...entry }),
      onModelCall: ({ phase, task, model: modelName, usage, error, elapsedMs }) => log({ planId, kind: 'model', phase, task, model: modelName, usage, ...(error ? { error } : {}), elapsedMs })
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

  async function startPlan(userId, body) {
    if (!isPlainObject(body)) return problem(422, 'invalid-plan-request', 'The body must be an object.');
    const unknown = Object.keys(body).filter((key) => !bodyKeys.has(key));
    if (unknown.length) return problem(422, 'invalid-plan-request', `Unknown field ${unknown[0]}. The owner, the group members and their caps come from your session and your group.`);
    if (body.party !== 'group' && body.party !== 'solo') return problem(422, 'invalid-plan-request', 'party must be "group" or "solo".');
    if (!isPlainObject(body.request)) return problem(422, 'invalid-plan-request', 'request must be an object.');
    if (Object.hasOwn(body.request, 'budget')) return problem(422, 'invalid-plan-request', 'The budget comes from your group caps or from budgetVnd, not from the request.');

    const found = budgetFor(userId, body);
    if (found.error) return found.error;
    const request = { ...structuredClone(body.request), budget: found.budget };
    const checked = validateTripRequest(request, { data });
    if (!checked.ok) return problem(422, 'invalid-plan-request', checked.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '), { issues: checked.issues });

    if (running.has(userId)) return problem(409, 'plan-in-progress', 'Your previous plan request is still running. Wait for it to finish.');
    running.add(userId);
    try {
      const planId = newId();
      const ctx = { userId, groupId: found.groupId, budget: found.budget };
      let proposal;
      try {
        proposal = await agentFor({ planId, start: request.start }).proposeCandidates({ ctx, request });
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
      const ctx = { userId: draft.ownerId, groupId: draft.groupId, budget: draft.budget };
      const built = await agentFor({ planId, start: draft.start }).buildSchedule({
        ctx,
        request: draft.request,
        candidates: proposed,
        memo: draft.agentMemo,
        pinnedPlaceIds,
        removedPlaceIds,
        run: draft.run
      });
      if (!built.schedule) throw new AgentError('model-output-invalid', 'The agent produced no schedule.');
      return { schedule: built.schedule, run: built.run };
    },

    // Save's backend validation (contract C10) with the current forecast.
    // The trip-window rule is checked once the schedule has the right shape.
    validateForSave({ plan, data: savedData = data, budget, group, draft }) {
      const issues = validatePlanForSave({ plan, data: savedData, weather: currentWeather(), budget, group, start: draft?.start ?? undefined });
      if (!draft?.request || issues.some((issue) => issue.rule === RULES.SCHEMA)) return issues;
      return [...tripWindowIssues(plan, draft.request), ...issues];
    }
  });
}
