import { formatVietnamInstant } from '../vn-time.mjs';
import { validateTripRequest } from '../trip-request.mjs';

export const prefix = '/manual-plans';

const problemBase = 'https://ai-travel-planner.example/problems/';
const bodyKeys = new Set(['request', 'party', 'groupId', 'budgetVnd', 'runId']);

function problem(status, type, detail, extra = {}) {
  return {
    status,
    headers: { 'content-type': 'application/problem+json' },
    body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail, ...extra }
  };
}

function budgetFor(groups, userId, body) {
  if (body.party === 'solo') {
    if (body.groupId !== undefined) return { error: problem(422, 'invalid-manual-plan', 'A solo plan has no groupId.') };
    if (!Number.isSafeInteger(body.budgetVnd) || body.budgetVnd < 0) return { error: problem(422, 'invalid-manual-plan', 'budgetVnd must be a non-negative whole number.') };
    return { budget: { kind: 'individual', amountVnd: body.budgetVnd }, groupId: null };
  }
  if (body.party !== 'group') return { error: problem(422, 'invalid-manual-plan', 'party must be "group" or "solo".') };
  if (body.budgetVnd !== undefined) return { error: problem(422, 'invalid-manual-plan', 'A group plan takes its caps from the group.') };
  const memberships = groups.groupsOf(userId);
  const group = body.groupId === undefined
    ? (memberships.length === 1 ? memberships[0] : null)
    : memberships.find((candidate) => candidate.id === body.groupId) ?? null;
  if (!group) {
    if (body.groupId === undefined && memberships.length > 1) return { error: problem(409, 'group-choice-required', `You belong to ${memberships.length} groups. Choose one.`) };
    return { error: problem(404, 'group-not-found', 'You are not a member of that group.') };
  }
  const missing = group.members.filter((member) => !Number.isInteger(member.spendingCapVnd)).length;
  if (missing) return { error: problem(409, 'group-caps-missing', 'Every group member must set a spending cap first.') };
  return {
    budget: { kind: 'group', totalVnd: group.totalCapVnd, memberCapsVnd: group.members.map((member) => member.spendingCapVnd) },
    groupId: group.id
  };
}

export function createFeature({ data, groups, drafts, runs, now = () => Date.now() }) {
  return {
    handle({ method, path, userId, body }) {
      if (method !== 'POST' || path !== '/manual-plans') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in before making a manual plan.');
      if (!body || typeof body !== 'object' || Array.isArray(body)) return problem(422, 'invalid-manual-plan', 'The body must be an object.');
      const unknown = Object.keys(body).filter((key) => !bodyKeys.has(key));
      if (unknown.length) return problem(422, 'invalid-manual-plan', `Unknown field ${unknown[0]}.`);
      if (!runs.usable(body.runId, userId, 'manual')) return problem(422, 'invalid-run', 'runId must be an open manual run of yours with no plan yet.');
      if (!body.request || typeof body.request !== 'object' || Array.isArray(body.request)) return problem(422, 'invalid-manual-plan', 'request must be an object.');
      if (Object.hasOwn(body.request, 'budget') || Object.hasOwn(body.request, 'asOf')) return problem(422, 'invalid-manual-plan', 'Budget and asOf are set by the server.');

      const found = budgetFor(groups, userId, body);
      if (found.error) return found.error;
      const request = { ...structuredClone(body.request), budget: found.budget, asOf: formatVietnamInstant(now()).slice(0, 10) };
      const checked = validateTripRequest(request, { data });
      if (!checked.ok) return problem(422, 'invalid-manual-plan', checked.issues.map((issue) => `${issue.path}: ${issue.detail}`).join(' '), { issues: checked.issues });

      const draft = {
        id: body.runId,
        ownerId: userId,
        groupId: found.groupId,
        mode: 'manual',
        phase: 'schedule-review',
        budget: found.budget,
        request,
        start: request.start ?? null,
        schedule: { stops: [] },
        version: 0,
        editCount: 0
      };
      drafts.set(draft.id, draft);
      return {
        status: 201,
        headers: { 'content-type': 'application/json', location: `/plans/${encodeURIComponent(draft.id)}` },
        body: { planId: draft.id, phase: draft.phase, version: draft.version }
      };
    }
  };
}
