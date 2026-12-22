// GET /ops/events?id=&event=&since= → 200 { events }, oldest first
//
// The raw lines of the event log (docs/pa5-contracts.md, E1), for an admin
// only, so that criterion 4's evidence does not wait for criterion 3's pages.
// Read-only.

export const prefix = '/ops';

const problemBase = 'https://ai-travel-planner.example/problems/';

function problem(status, type, detail) {
  return { status, headers: { 'content-type': 'application/problem+json' }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail } };
}

export function createFeature({ events }) {
  return {
    handle({ method, path, query = {}, userId, role }) {
      if (method !== 'GET' || path !== '/ops/events') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to read the log.');
      if (role !== 'admin') return problem(403, 'admin-required', 'Only an admin account can read the log.');
      const { id, event, since } = query;
      return { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: { events: events.query({ id, event, since }) } };
    }
  };
}
