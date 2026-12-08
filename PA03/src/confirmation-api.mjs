import { validatePlanForSave } from './plan-validator.mjs';

const problemBase = 'https://ai-travel-planner.example/problems/';

function response(status, body, contentType = 'application/json') {
  return { status, headers: { 'content-type': contentType }, body };
}

function problem(status, type, detail) {
  return response(status, {
    status,
    type: `${problemBase}${type}`,
    title: type.replaceAll('-', ' '),
    detail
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

function scheduleHonorsSelection(schedule, confirmed) {
  if (!schedule || typeof schedule !== 'object' || !Array.isArray(schedule.stops) || !schedule.stops.length) return false;
  const stopPlaceIds = new Set(schedule.stops.map((stop) => stop?.placeId));
  const selectedIds = new Set(confirmed.candidates.map((candidate) => candidate.placeId));
  return confirmed.pinnedPlaceIds.every((placeId) => stopPlaceIds.has(placeId))
    && confirmed.removedPlaceIds.every((placeId) => !stopPlaceIds.has(placeId))
    && [...stopPlaceIds].every((placeId) => selectedIds.has(placeId));
}

export function calculatePerPersonSpending(plan, catalog) {
  if (!catalog || !plan || !Array.isArray(plan.stops) || !plan.stops.length) return null;
  let totalVnd = 0;
  for (const stop of plan.stops) {
    const place = catalog.place(stop?.placeId);
    const item = place?.menu?.find((candidate) => candidate.id === stop?.itemId);
    if (!place || !item) return null;
    totalVnd += place.ticketPriceVnd + item.priceVnd;
  }
  return totalVnd;
}

function scheduleReview(draft, catalog) {
  return {
    planId: draft.id,
    phase: draft.phase,
    warning: draft.warning ?? null,
    schedule: structuredClone(draft.schedule),
    perPersonSpendingVnd: calculatePerPersonSpending(draft.schedule, catalog)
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

export function createConfirmationApi({ groups, drafts = new Map(), sharedPlans = new Map(), catalog, buildSchedule }) {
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
          if (!groups.view(shared.groupId, userId)) return problem(404, 'plan-not-found', 'No visible plan exists.');
          return response(200, {
            planId: shared.id,
            phase: 'shared',
            schedule: structuredClone(shared.schedule),
            perPersonSpendingVnd: shared.perPersonSpendingVnd
          });
        }
        const draft = ownedDraft(drafts, planRoute[1], userId);
        if (!draft || draft.phase !== 'schedule-review') return problem(404, 'plan-not-found', 'No visible plan exists.');
        return response(200, scheduleReview(draft, catalog));
      }

      const candidatesRoute = /^\/plans\/([^/]+)\/candidates$/.exec(path);
      if (method === 'GET' && candidatesRoute) {
        const draft = ownedDraft(drafts, candidatesRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (!validCandidates(draft.candidates)) return problem(422, 'invalid-agent-candidates', 'The agent must propose 8 to 12 scored places with reasoning.');
        return response(200, {
          planId: draft.id,
          phase: draft.phase ?? 'candidate-review',
          warning: draft.warning ?? null,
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

        let schedule;
        try {
          schedule = await buildSchedule({
            planId: draft.id,
            ownerId: draft.ownerId,
            groupId: draft.groupId,
            candidates: structuredClone(confirmed.candidates),
            pinnedPlaceIds: [...confirmed.pinnedPlaceIds]
          });
        } catch {
          return problem(502, 'schedule-build-failed', 'The agent could not build a schedule from the confirmed places.');
        }
        const currentDraft = ownedDraft(drafts, confirmationRoute[1], userId);
        if (currentDraft !== draft || (currentDraft.phase && currentDraft.phase !== 'candidate-review')) {
          return problem(409, 'candidate-review-complete', 'Candidate choices have already been confirmed.');
        }
        if (!scheduleHonorsSelection(schedule, confirmed)) {
          return problem(502, 'agent-selection-violation', 'The generated schedule did not preserve every pin and removal.');
        }

        draft.selection = {
          pinnedPlaceIds: [...confirmed.pinnedPlaceIds],
          removedPlaceIds: [...confirmed.removedPlaceIds]
        };
        draft.schedule = structuredClone(schedule);
        draft.phase = 'schedule-review';
        drafts.set(draft.id, draft);
        return response(200, scheduleReview(draft, catalog));
      }

      const scheduleRoute = /^\/plans\/([^/]+)\/schedule$/.exec(path);
      if (method === 'PUT' && scheduleRoute) {
        const draft = ownedDraft(drafts, scheduleRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (draft.phase !== 'schedule-review') return problem(409, 'schedule-review-unavailable', 'Confirm candidate places before editing the schedule.');
        if (
          !body
          || typeof body !== 'object'
          || !Array.isArray(body.stops)
          || !body.stops.length
          || body.stops.some((stop) => !stop || typeof stop !== 'object' || Array.isArray(stop))
        ) {
          return problem(422, 'invalid-schedule-draft', 'A schedule draft must contain at least one stop.');
        }
        draft.schedule = structuredClone(body);
        drafts.set(draft.id, draft);
        return response(200, scheduleReview(draft, catalog));
      }

      const saveRoute = /^\/plans\/([^/]+)\/save$/.exec(path);
      if (method === 'POST' && saveRoute) {
        const existing = sharedPlans.get(saveRoute[1]);
        if (existing) {
          if (existing.ownerId !== userId) return problem(404, 'plan-not-found', 'No owned draft exists.');
          return response(200, {
            planId: existing.id,
            phase: 'shared',
            schedule: structuredClone(existing.schedule),
            perPersonSpendingVnd: existing.perPersonSpendingVnd
          });
        }

        const draft = ownedDraft(drafts, saveRoute[1], userId);
        if (!draft) return problem(404, 'plan-not-found', 'No owned draft exists.');
        if (draft.phase !== 'schedule-review') return problem(409, 'schedule-review-unavailable', 'Confirm candidate places before saving the schedule.');
        if (draft.warning) return problem(409, 'limit-warning-draft', 'A draft returned after an agent limit cannot be shared. Start a new run.');
        if (!catalog) return problem(503, 'catalog-unavailable', 'The checked place catalog is unavailable.');
        const group = groups.view(draft.groupId, userId);
        const issues = validatePlanForSave({ plan: body, catalog, group });
        if (issues.length) return validationProblem(issues[0]);

        draft.schedule = structuredClone(body);
        draft.phase = 'shared';
        const shared = {
          id: draft.id,
          ownerId: draft.ownerId,
          groupId: draft.groupId,
          schedule: structuredClone(draft.schedule),
          perPersonSpendingVnd: calculatePerPersonSpending(draft.schedule, catalog)
        };
        sharedPlans.set(shared.id, shared);
        drafts.set(draft.id, draft);
        return response(201, {
          planId: shared.id,
          phase: 'shared',
          schedule: structuredClone(shared.schedule),
          perPersonSpendingVnd: shared.perPersonSpendingVnd
        });
      }

      return problem(404, 'not-found', 'No matching endpoint exists.');
    }
  };
}
