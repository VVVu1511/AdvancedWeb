import { RUN_MODES } from '../run-registry.mjs';

// POST /runs { mode: 'agent' | 'manual', requestRef? } → 201 { runId, openedAt }
// The page calls it when the user opens a request (docs/pa5-contracts.md, E2).

export const prefix = '/runs';

const problemBase = 'https://ai-travel-planner.example/problems/';
const refPattern = /^[A-Za-z0-9_-]{1,40}$/;

function problem(status, type, detail) {
  return { status, headers: { 'content-type': 'application/problem+json' }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail } };
}

export function createFeature({ runs }) {
  return {
    handle({ method, path, userId, body }) {
      if (method !== 'POST' || path !== '/runs') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in before opening a request.');
      if (!RUN_MODES.includes(body?.mode)) return problem(422, 'invalid-run', 'mode must be "agent" or "manual".');
      if (body.requestRef !== undefined && !refPattern.test(body.requestRef)) return problem(422, 'invalid-run', 'requestRef must be a short id such as r01.');
      const run = runs.open(userId, body.mode, body.requestRef);
      return { status: 201, headers: { 'content-type': 'application/json' }, body: { runId: run.id, openedAt: run.openedAt } };
    }
  };
}
