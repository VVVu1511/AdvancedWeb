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
      || typeof candidate.score !== 'number'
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

export function createConfirmationApi({ groups, drafts = new Map(), buildSchedule }) {
  if (!groups || typeof groups.view !== 'function') throw new TypeError('A group store is required.');
  if (typeof buildSchedule !== 'function') throw new TypeError('A schedule builder is required.');

  return {
    drafts,
    async handle({ method, path, userId, body }) {
      if (!userId) return problem(401, 'authentication-required', 'Sign in before reviewing a plan.');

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
        if (!scheduleHonorsSelection(schedule, confirmed)) {
          return problem(502, 'agent-selection-violation', 'The generated schedule did not preserve every pin and removal.');
        }

        draft.selection = {
          pinnedPlaceIds: [...confirmed.pinnedPlaceIds],
          removedPlaceIds: [...confirmed.removedPlaceIds]
        };
        draft.schedule = structuredClone(schedule);
        draft.phase = 'schedule-review';
        return response(200, {
          planId: draft.id,
          phase: draft.phase,
          warning: draft.warning ?? null,
          schedule: structuredClone(draft.schedule)
        });
      }

      return problem(404, 'not-found', 'No matching endpoint exists.');
    }
  };
}
