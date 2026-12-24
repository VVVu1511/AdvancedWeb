import { createConfirmationApi } from './confirmation-api.mjs';
import { createCatalog } from './catalog.mjs';
import { createPlacesApi } from './places-api.mjs';
import { createGroupApi } from './groups-api.mjs';
import { GroupStore } from './groups.mjs';
import { createSessionApi, SessionStore } from './session-api.mjs';
import { createWebApp } from './web-app.mjs';

const problemBase = 'https://ai-travel-planner.example/problems/';

function notFound() {
  return {
    status: 404,
    headers: { 'content-type': 'application/problem+json' },
    body: { status: 404, type: `${problemBase}not-found`, title: 'not found', detail: 'No matching endpoint exists.' }
  };
}

function agentUnavailable() {
  return {
    status: 503,
    headers: { 'content-type': 'application/problem+json' },
    body: { status: 503, type: `${problemBase}agent-unavailable`, title: 'agent unavailable', detail: 'The planning agent is not configured on this server.' }
  };
}

export function createPa3Application({
  accounts,
  groups = new GroupStore(),
  drafts = new Map(),
  sharedPlans = new Map(),
  catalog,
  data,
  buildSchedule,
  validateForSave,
  planRequests = null,
  features = null,
  events = null,
  runs = null,
  secureCookies = true,
  sessionTtlMs,
  now
}) {
  const sessions = new SessionStore({ accounts, secureCookies, ttlMs: sessionTtlMs, now });
  const sessionApi = createSessionApi({ sessions });
  const groupApi = createGroupApi({ groups });
  // Place search is public and read-only (src/places-api.mjs).
  const placesCatalog = catalog ?? (data ? createCatalog(data) : null);
  const placesApi = placesCatalog ? createPlacesApi({ catalog: placesCatalog }) : null;
  const confirmationApi = createConfirmationApi({ groups, drafts, sharedPlans, catalog, data, buildSchedule, validateForSave, events, runs, now });
  const api = {
    async handle(request) {
      if (request.path === '/session' || request.path.startsWith('/session/')) return sessionApi.handle(request);
      if (placesApi && (request.path === '/places' || request.path.startsWith('/places/'))) return placesApi.handle(request);
      if (request.path === '/groups' || request.path.startsWith('/groups/') || request.path.startsWith('/group-invites/')) return groupApi.handle(request);
      if (request.path === '/plans') {
        if (!planRequests) return agentUnavailable();
        return (await planRequests.handle(request)) ?? notFound();
      }
      if (request.path.startsWith('/plans/')) return confirmationApi.handle(request);
      const feature = features?.match(request.path);
      return (await feature?.handle(request)) ?? notFound();
    }
  };
  return {
    app: createWebApp({ api }),
    authenticate: (request) => sessions.authenticate(request),
    sessions,
    groups,
    drafts,
    sharedPlans
  };
}
