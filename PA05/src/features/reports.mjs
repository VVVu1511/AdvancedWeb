import { randomUUID } from 'node:crypto';
import { createPlanAccess } from '../plan-access.mjs';

// Report a problem on a stop (brief, scope 8).
//
//   GET   /reports        the reports on plans you may see; an admin sees all
//   POST  /reports        { planId, stopIndex, placeId, kind }
//   PATCH /reports/:id    { status: 'resolved' | 'open' }, admin
//
// A report has no free text: nothing a user wrote can reach the agent or the
// log. Its line problem.reported carries the plan's id, so it is part of that
// run's log.

export const prefix = '/reports';
export const KINDS = Object.freeze(['closed', 'wrong-price', 'too-far', 'not-a-good-fit']);

const problemBase = 'https://ai-travel-planner.example/problems/';
function problem(status, type, detail) {
  return { status, headers: { 'content-type': 'application/problem+json' }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail } };
}
const json = (status, body) => ({ status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body });

export function createFeature({ store, events, data, drafts, sharedPlans, groups, now = () => Date.now(), newId = randomUUID }) {
  const reports = store('reports');
  const access = createPlanAccess({ drafts, sharedPlans, groups });
  const shown = (report, userId) => ({
    id: report.id, planId: report.planId, stopIndex: report.stopIndex, placeId: report.placeId,
    placeName: data.place(report.placeId)?.name ?? report.placeId,
    kind: report.kind, status: report.status, reportedAt: report.reportedAt, mine: report.userId === userId
  });

  return {
    handle({ method, path, userId, role, body }) {
      if (path !== '/reports' && !/^\/reports\/[^/]+$/.test(path)) return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to report a problem.');

      if (method === 'GET' && path === '/reports') {
        const visible = [...reports.values()].filter((report) => role === 'admin' || report.userId === userId || access.view(report.planId, userId));
        return json(200, { reports: visible.sort((first, second) => second.reportedAt.localeCompare(first.reportedAt)).map((report) => shown(report, userId)) });
      }

      if (method === 'POST' && path === '/reports') {
        const plan = access.view(body?.planId, userId);
        if (!plan?.schedule) return problem(404, 'plan-not-found', 'There is no schedule with this id that you may see.');
        const stop = Number.isInteger(body.stopIndex) ? plan.schedule.stops[body.stopIndex] : undefined;
        if (!stop) return problem(422, 'invalid-report', 'stopIndex must be a stop of this schedule, counted from 0.');
        // The schedule may have been edited since the page was opened.
        if (body.placeId !== undefined && body.placeId !== stop.placeId) return problem(409, 'stop-changed', 'The schedule has changed since you opened this page. Choose the stop again.');
        if (!KINDS.includes(body.kind)) return problem(422, 'invalid-report', `kind must be one of ${KINDS.join(', ')}.`);
        const same = [...reports.values()].find((report) => report.userId === userId && report.planId === plan.id && report.placeId === stop.placeId && report.kind === body.kind && report.status === 'open');
        if (same) return problem(409, 'already-reported', 'You have already reported this problem, and it is still open.');
        const report = { id: newId(), planId: plan.id, stopIndex: body.stopIndex, placeId: stop.placeId, kind: body.kind, userId, status: 'open', reportedAt: new Date(now()).toISOString() };
        reports.set(report.id, report);
        events.emit('problem.reported', { id: plan.id, reportId: report.id, kind: report.kind, stopIndex: report.stopIndex, placeId: report.placeId });
        return json(201, shown(report, userId));
      }

      if (method === 'PATCH' && path !== '/reports') {
        if (role !== 'admin') return problem(403, 'admin-required', 'Only an admin can close a report.');
        const report = reports.get(path.slice('/reports/'.length));
        if (!report) return problem(404, 'report-not-found', 'There is no report with this id.');
        if (body?.status !== 'open' && body?.status !== 'resolved') return problem(422, 'invalid-report', 'status must be open or resolved.');
        const next = { ...report, status: body.status };
        reports.set(report.id, next);
        events.emit('problem.updated', { id: report.planId, reportId: report.id, status: next.status });
        return json(200, shown(next, userId));
      }
      return null;
    }
  };
}
