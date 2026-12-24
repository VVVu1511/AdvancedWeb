import { computeMetrics, recentRuns, traceOf } from '../ops-metrics.mjs';
import { createPlanAccess } from '../plan-access.mjs';
import { readSlo } from '../slo-alert.mjs';

// What the team sees of the agent (docs/pa5-contracts.md, E1). Read-only.
//
//   GET /ops/events?id=&event=&since=  the raw lines, for an admin
//   GET /ops/metrics?hours=24          the dashboard's numbers, for an admin
//   GET /ops/runs                      the latest runs, for an admin
//   GET /ops/runs/:id                  one run: its lines and its trace, for an
//                                      admin and for whoever may see the plan,
//                                      so a problem report can link to it

export const prefix = '/ops';

const problemBase = 'https://ai-travel-planner.example/problems/';
const HOURS = [24, 168];

function problem(status, type, detail) {
  return { status, headers: { 'content-type': 'application/problem+json' }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail } };
}
const json = (body) => ({ status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body });

// The month's spending cap on the model, at list price. It is shown, not
// enforced: the plan quota of each account is what bounds the bill.
export function readCap(env = {}) {
  const cap = Number(env.ATP_MODEL_CAP_USD || 5);
  if (!Number.isFinite(cap) || cap <= 0) throw new Error('ATP_MODEL_CAP_USD must be a number above 0.');
  return cap;
}

export function createFeature({ events, drafts = new Map(), sharedPlans = new Map(), groups = { view: () => null }, runs = null, env = {}, now = () => Date.now() }) {
  const access = createPlanAccess({ drafts, sharedPlans, groups });
  const slo = readSlo(env);
  const capUsd = readCap(env);
  const freeTier = env.ATP_MODEL_FREE_TIER === '1';
  return {
    handle({ method, path, query = {}, userId, role }) {
      if (method !== 'GET') return null;
      const one = /^\/ops\/runs\/([A-Za-z0-9_-]{1,80})$/.exec(path);
      if (!one && !['/ops/events', '/ops/metrics', '/ops/runs'].includes(path)) return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to read the log.');
      if (one) {
        const allowed = role === 'admin' || access.view(one[1], userId) || runs?.get(one[1])?.userId === userId;
        const lines = allowed ? events.query({ id: one[1] }) : [];
        if (!lines.length) return problem(404, 'run-not-found', 'There is no run with this id that you may see.');
        return json({ id: one[1], events: lines, trace: traceOf(lines) });
      }
      if (role !== 'admin') return problem(403, 'admin-required', 'Only an admin account can read the whole log.');
      if (path === '/ops/events') {
        // Any ISO time, also with +07:00; a + that was not escaped in the
        // address arrives as a space.
        const since = query.since ? Date.parse(query.since.replace(/ (\d\d:\d\d)$/, '+$1')) : undefined;
        if (Number.isNaN(since)) return problem(422, 'invalid-since', 'since must be an ISO time, for example 2026-12-24T07:00:00Z.');
        return json({ events: events.query({ id: query.id, event: query.event, since: since === undefined ? undefined : new Date(since).toISOString() }) });
      }
      if (path === '/ops/runs') return json({ runs: recentRuns(events.query(), { now: now() }) });
      const hours = Number(query.hours ?? 24);
      if (!HOURS.includes(hours)) return problem(422, 'invalid-window', `hours must be ${HOURS.join(' or ')}.`);
      return json(computeMetrics(events.query(), { now: now(), hours, slo, capUsd, freeTier }));
    }
  };
}
