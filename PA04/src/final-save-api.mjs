import { validatePlanForSave } from './plan-validator.mjs';

const problemBase = 'https://ai-travel-planner.example/problems/';

function response(status, body, contentType = 'application/json') { return { status, headers: { 'content-type': contentType }, body }; }

function rejection(issue) {
  return response(422, { status: 422, type: `${problemBase}plan-${issue.rule}-failed`, title: 'Plan validation failed', detail: issue.detail, rule: issue.rule }, 'application/problem+json');
}

export function createFinalSaveApi({ catalog, data = catalog?.data, weather, groups, drafts }) {
  return {
    handle({ method, path, userId, body }) {
      const route = /^\/plans\/([^/]+)\/save$/.exec(path);
      if (method !== 'POST' || !route) return response(404, { status: 404, type: `${problemBase}not-found`, title: 'Not found', detail: 'No matching endpoint exists.' }, 'application/problem+json');
      if (!userId) return response(401, { status: 401, type: `${problemBase}authentication-required`, title: 'Authentication required', detail: 'Use a bearer token for a user.' }, 'application/problem+json');
      const draft = drafts.get(route[1]);
      if (!draft || draft.ownerId !== userId) return response(404, { status: 404, type: `${problemBase}plan-not-found`, title: 'Plan not found', detail: 'No owned draft exists.' }, 'application/problem+json');
      const group = draft.groupId ? groups?.view(draft.groupId, userId) : null;
      const issues = validatePlanForSave({ plan: body, catalog, data, weather, group, budget: draft.budget, start: draft.start });
      if (issues.length) return rejection(issues[0]);
      return response(200, { planId: draft.id, validation: 'passed' });
    }
  };
}
