import { validatePlanForSave } from './plan-validator.mjs';
import { RULES, validatePlanShape } from './plan-schema.mjs';
import { computeSpending } from './spending.mjs';

const problemBase = 'https://ai-travel-planner.example/problems/';

function response(status, body, contentType = 'application/json') {
  return { status, headers: { 'content-type': contentType }, body };
}

function problem(status, type, detail, extra = {}) {
  return response(status, {
    status,
    type: `${problemBase}${type}`,
    title: type.replaceAll('-', ' '),
    detail,
    ...extra
  }, 'application/problem+json');
}

function ownedDraft(drafts, planId, userId) {
  const draft = drafts.get(planId);
  return draft?.ownerId === userId ? draft : null;
}

function validCandidates(candidates) {
  if (!Array.isArray(candidates) || candidates.length < 8 || candidates.length > 12) return false;
  const placeIds = new Set();
  return candidates.every((candidate) => {
    if (
      typeof candidate?.placeId !== 'string'
      || !candidate.placeId
      || placeIds.has(candidate.placeId)
      || typeof candidate.name !== 'string'
      || !candidate.name
      || !Number.isFinite(candidate.score)
      || candidate.score < 0
      || candidate.score > 10
      || typeof candidate.reasoning !== 'string'
      || !candidate.reasoning
    ) return false;
    placeIds.add(candidate.placeId);
    return true;
  });
}

function selection(body, candidates) {
  const pinnedPlaceIds = body?.pinnedPlaceIds;
  const removedPlaceIds = body?.removedPlaceIds;
  if (!Array.isArray(pinnedPlaceIds) || !Array.isArray(removedPlaceIds)) return null;
  if (![...pinnedPlaceIds, ...removedPlaceIds].every((placeId) => typeof placeId === 'string')) return null;
  const pinned = new Set(pinnedPlaceIds);
  const removed = new Set(removedPlaceIds);
  if (pinned.size !== pinnedPlaceIds.length || removed.size !== removedPlaceIds.length) return null;
  const candidateIds = new Set(candidates.map((candidate) => candidate.placeId));
  if ([...pinned].some((placeId) => removed.has(placeId))) return null;
  if ([...pinned, ...removed].some((placeId) => !candidateIds.has(placeId))) return null;
  const selected = candidates.filter((candidate) => !removed.has(candidate.placeId));
  if (!selected.length) return null;
  return { pinnedPlaceIds: [...pinned], removedPlaceIds: [...removed], candidates: selected };
}

function selectionIssue(schedule, confirmed) {
  if (!confirmed) return null;
  const stopPlaceIds = new Set(schedule.stops.map((stop) => stop?.placeId));
  const missingPins = confirmed.pinnedPlaceIds.filter((placeId) => !stopPlaceIds.has(placeId));
  const restoredRemovals = confirmed.removedPlaceIds.filter((placeId) => stopPlaceIds.has(placeId));
  if (!missingPins.length && !restoredRemovals.length) return null;
  const details = [];
  if (missingPins.length) details.push(`Keep pinned place${missingPins.length === 1 ? '' : 's'}: ${missingPins.join(', ')}.`);
  if (restoredRemovals.length) details.push(`Remove place${restoredRemovals.length === 1 ? '' : 's'}: ${restoredRemovals.join(', ')}.`);
  return { rule: RULES.SELECTION, detail: details.join(' ') };
}

function reviewIssue(schedule, confirmed) {
  const shape = validatePlanShape(schedule);
  return shape.issues[0] ?? selectionIssue(schedule, confirmed);
}

const limitNames = Object.freeze({
  'tool-calls': '12 tool-call',
  'repair-rounds': '2 repair-round',
  time: '90-second'
});

function validRun(run) {
  return Boolean(
    run
    && Number.isInteger(run.toolCalls)
    && run.toolCalls >= 0
    && run.toolCalls <= 12
    && Number.isInteger(run.repairRounds)
    && run.repairRounds >= 0
    && run.repairRounds <= 2
    && Number.isInteger(run.elapsedMs)
    && run.elapsedMs >= 0
    && (run.elapsedMs <= 90_000 || run.limitHit === 'time')
    && (run.limitHit === null || Object.hasOwn(limitNames, run.limitHit))
  );
}

function runWarning(run, legacyWarning = null) {
  if (run?.limitHit) return `The agent reached the ${limitNames[run.limitHit]} limit. This draft cannot be shared.`;
  return legacyWarning;
}

// What the agent wants the group to know about this plan: a holiday, moved
// outdoor stops, a fallback (docs/pa5-contracts.md, E7). Text only.
function noticesOf(plan) {
  return (Array.isArray(plan.notices) ? plan.notices : []).filter((notice) => typeof notice === 'string' && notice);
}

function budgetFor(draft, groups, userId) {
  if (draft.budget) return draft.budget;
  if (!draft.groupId) return null;
  const group = groups.view(draft.groupId, userId);
  if (!group) return null;
  return {
    kind: 'group',
    totalVnd: group.totalCapVnd,
    memberCapsVnd: group.members.map((member) => member.spendingCapVnd)
  };
}

function spendingFor(draft, { data, groups, userId }) {
  const budget = budgetFor(draft, groups, userId);
  if (!data || !budget) return null;
  try {
    return computeSpending({ stops: draft.schedule.stops, data, budget });
  } catch {
    return null;
  }
}

function placeOptionsFor(draft, data) {
  if (!data) return [];
  const removed = new Set(draft.selection?.removedPlaceIds ?? []);
  const candidateIds = Array.isArray(draft.candidates) && draft.candidates.length
    ? draft.candidates.map((candidate) => candidate.placeId)
    : draft.schedule.stops.map((stop) => stop.placeId);
  return [...new Set(candidateIds)]
    .filter((placeId) => !removed.has(placeId))
    .map((placeId) => data.place(placeId))
    .filter(Boolean)
    .map((place) => ({
      placeId: place.id,
      name: place.name,
      menu: data.menuOf(place.id).map((item) => ({ itemId: item.item_id, name: item.name, priceVnd: item.price_vnd }))
    }));
}

function scheduleReview(draft, dependencies) {
  const spending = spendingFor(draft, dependencies);
  return {
    planId: draft.id,
    phase: draft.phase,
    run: draft.run ? structuredClone(draft.run) : null,
    warning: runWarning(draft.run, draft.warning ?? null),
    notices: noticesOf(draft),
    schedule: structuredClone(draft.schedule),
    placeOptions: structuredClone(placeOptionsFor(draft, dependencies.data)),
    spending: spending ? structuredClone(spending) : null,
    perPersonSpendingVnd: spending?.perPersonVnd ?? null
  };
}

function validationProblem(issue) {
  return response(422, {
    status: 422,
    type: `${problemBase}plan-${issue.rule}-failed`,
    title: 'Plan validation failed',
    detail: issue.detail,
    rule: issue.rule
  }, 'application/problem+json');
}

export function createConfirmationApi({ groups, drafts = new Map(), sharedPlans = new Map(), catalog, data, buildSchedule, validateForSave = validatePlanForSave }) {
  if (!groups || typeof groups.view !== 'function') throw new TypeError('A group store is required.');
  if (typeof buildSchedule !== 'function') throw new TypeError('A schedule builder is required.');

  return {
    drafts,
    sharedPlans,
    async handle({ method, path, userId, body }) {
      if (!userId) return problem(401, 'authentication-required', 'Sign in before reviewing a plan.');

      const planRoute = /^\/plans\/([^/]+)$/.exec(path);
      if (method === 'GET' && planRoute) {
        const shared = sharedPlans.get(planRoute[1]);
        if (shared) {
          const canView = shared.budget?.kind === 'individual'
            ? shared.ownerId === userId
            : groups.view(shared.groupId, userId);
          if (!canView) return problem(404, 'plan-not-found', 'No visible plan exists.');
          return response(200, {
            planId: shared.id,
            phase: 'shared',
            notices: noticesOf(shared),
            schedule: structuredClone(shared.schedule),
            placeOptions: structuredClone(placeOptionsFor(shared, data)),
            spending: shared.spending ? structuredClone(shared.spending) : null,
            perPersonSpendingVnd: shared.spending?.perPersonVnd ?? null
          });
        }
        const draft = ownedDraft(drafts, planRoute[1], userId);
        if (!draft || draft.phase !== 'schedule-review') return problem(404, 'plan-not-found', 'No visible plan exists.');
        return response(200, scheduleReview(draft, { data, groups, userId }));
      }

      const candidatesRoute = /^\/plans\/([^/]+)\/candidates$/.exec(path);
      if (method === 'GET' && candidatesRoute) {
        const draft = ownedDraft(drafts, candidatesRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (!validCandidates(draft.candidates)) return problem(422, 'invalid-agent-candidates', 'The agent must propose 8 to 12 scored places with reasoning.');
        return response(200, {
          planId: draft.id,
          phase: draft.phase ?? 'candidate-review',
          run: draft.run ? structuredClone(draft.run) : null,
          warning: runWarning(draft.run, draft.warning ?? null),
          notices: noticesOf(draft),
          candidates: structuredClone(draft.candidates)
        });
      }

      const confirmationRoute = /^\/plans\/([^/]+)\/candidates\/confirm$/.exec(path);
      if (method === 'POST' && confirmationRoute) {
        const draft = ownedDraft(drafts, confirmationRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (draft.phase && draft.phase !== 'candidate-review') return problem(409, 'candidate-review-complete', 'Candidate choices have already been confirmed.');
        if (!validCandidates(draft.candidates)) return problem(422, 'invalid-agent-candidates', 'The agent must propose 8 to 12 scored places with reasoning.');
        const confirmed = selection(body, draft.candidates);
        if (!confirmed) return problem(422, 'invalid-candidate-selection', 'Pins and removals must be distinct places from this draft, with at least one place retained.');

        let build;
        try {
          build = await buildSchedule({
            planId: draft.id,
            ownerId: draft.ownerId,
            groupId: draft.groupId,
            candidates: structuredClone(confirmed.candidates),
            pinnedPlaceIds: [...confirmed.pinnedPlaceIds],
            run: draft.run ? structuredClone(draft.run) : null
          });
        } catch (error) {
          // A 422 from the agent is something the user can change: too many
          // pins, or no confirmed place that fits. The draft stays in
          // candidate review so they can choose again.
          if (error?.status === 422) return problem(422, 'schedule-not-possible', error.message, { code: error.code });
          return problem(502, 'schedule-build-failed', 'The agent could not build a schedule from the confirmed places.');
        }
        const currentDraft = ownedDraft(drafts, confirmationRoute[1], userId);
        if (currentDraft !== draft || (currentDraft.phase && currentDraft.phase !== 'candidate-review')) {
          return problem(409, 'candidate-review-complete', 'Candidate choices have already been confirmed.');
        }
        if (!build || typeof build !== 'object' || !validRun(build.run)) {
          return problem(502, 'schedule-build-failed', 'The agent returned an invalid schedule or run record.');
        }
        const generatedIssue = reviewIssue(build.schedule, confirmed);
        if (generatedIssue) return validationProblem(generatedIssue);

        draft.selection = {
          pinnedPlaceIds: [...confirmed.pinnedPlaceIds],
          removedPlaceIds: [...confirmed.removedPlaceIds]
        };
        draft.schedule = structuredClone(build.schedule);
        draft.run = structuredClone(build.run);
        if (build.notices) draft.notices = noticesOf(build);
        draft.phase = 'schedule-review';
        drafts.set(draft.id, draft);
        return response(200, scheduleReview(draft, { data, groups, userId }));
      }

      const scheduleRoute = /^\/plans\/([^/]+)\/schedule$/.exec(path);
      if (method === 'PUT' && scheduleRoute) {
        const draft = ownedDraft(drafts, scheduleRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (draft.phase !== 'schedule-review') return problem(409, 'schedule-review-unavailable', 'Confirm candidate places before editing the schedule.');
        const editIssue = reviewIssue(body, draft.selection);
        if (editIssue?.rule === RULES.SCHEMA) {
          return problem(422, 'invalid-schedule-draft', editIssue.detail, { rule: editIssue.rule, path: editIssue.path });
        }
        if (editIssue) return validationProblem(editIssue);
        draft.schedule = structuredClone(body);
        drafts.set(draft.id, draft);
        return response(200, scheduleReview(draft, { data, groups, userId }));
      }

      const saveRoute = /^\/plans\/([^/]+)\/save$/.exec(path);
      if (method === 'POST' && saveRoute) {
        const existing = sharedPlans.get(saveRoute[1]);
        if (existing) {
          if (existing.ownerId !== userId) return problem(404, 'plan-not-found', 'No owned draft exists.');
          return response(200, {
            planId: existing.id,
            phase: 'shared',
            notices: noticesOf(existing),
            schedule: structuredClone(existing.schedule),
            placeOptions: structuredClone(placeOptionsFor(existing, data)),
            spending: existing.spending ? structuredClone(existing.spending) : null,
            perPersonSpendingVnd: existing.spending?.perPersonVnd ?? null
          });
        }

        const draft = ownedDraft(drafts, saveRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (draft.phase !== 'schedule-review') return problem(409, 'schedule-review-unavailable', 'Confirm candidate places before saving the schedule.');
        const warning = runWarning(draft.run, draft.warning ?? null);
        if (warning) return problem(409, 'limit-warning-draft', warning, { rule: RULES.LIMIT_WARNING });
        const saveIssue = reviewIssue(body, draft.selection);
        if (saveIssue) return validationProblem(saveIssue);
        if (!data) return problem(503, 'place-data-unavailable', 'The published place data is unavailable.');
        const budget = budgetFor(draft, groups, userId);
        if (!budget) return validationProblem({ rule: RULES.SPENDING, detail: 'A valid individual or group budget is required.' });
        let spending;
        try {
          spending = computeSpending({ stops: body.stops, data, budget });
        } catch (error) {
          return validationProblem({ rule: RULES.SCHEMA, detail: error.message });
        }
        if (spending.issues.length) return validationProblem(spending.issues[0]);
        const group = draft.groupId ? groups.view(draft.groupId, userId) : null;
        const issues = await validateForSave({ plan: body, catalog, data, budget, group, draft });
        if (issues.length) return validationProblem(issues[0]);

        draft.schedule = structuredClone(body);
        draft.phase = 'shared';
        const shared = {
          id: draft.id,
          ownerId: draft.ownerId,
          groupId: draft.groupId,
          budget: structuredClone(budget),
          notices: noticesOf(draft),
          schedule: structuredClone(draft.schedule),
          spending: structuredClone(spending)
        };
        sharedPlans.set(shared.id, shared);
        drafts.set(draft.id, draft);
        return response(201, {
          planId: shared.id,
          phase: 'shared',
          notices: noticesOf(shared),
          schedule: structuredClone(shared.schedule),
          placeOptions: structuredClone(placeOptionsFor(shared, data)),
          spending: structuredClone(shared.spending),
          perPersonSpendingVnd: shared.spending.perPersonVnd
        });
      }

      return problem(404, 'not-found', 'No matching endpoint exists.');
    }
  };
}
