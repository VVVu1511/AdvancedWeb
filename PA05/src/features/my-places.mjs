// My places (brief, section 3): each member's saved (want-to-go) and visited (checked-in) places.
//   GET    /my-places      : current member's want-to-go and visited places
//   PUT    /my-places      : update current member's visitedPlaceIds and/or wantToGoIds

export const prefix = '/my-places';

const problemBase = 'https://ai-travel-planner.example/problems/';
function problem(status, type, detail) {
  return {
    status,
    headers: { 'content-type': 'application/problem+json' },
    body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail }
  };
}
const json = (status, body) => ({
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body
});

export function createFeature({ profiles, store, data }) {
  const wantToGo = store('my-places-want');

  return {
    handle({ method, path, userId, body }) {
      if (path !== '/my-places') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to view your places.');

      if (method === 'GET') {
        const profile = profiles.get(userId);
        const saved = wantToGo.get(userId) ?? [];
        return json(200, {
          interests: [...profile.interests],
          visitedPlaceIds: [...profile.visitedPlaceIds],
          wantToGoIds: [...saved]
        });
      }

      if (method === 'PUT') {
        const { visitedPlaceIds, wantToGoIds } = body || {};
        if (visitedPlaceIds !== undefined) {
          if (!Array.isArray(visitedPlaceIds) || visitedPlaceIds.some((id) => typeof id !== 'string' || (data && !data.place(id)))) {
            return problem(422, 'invalid-my-places', 'visitedPlaceIds must be an array of known place ids.');
          }
        }
        if (wantToGoIds !== undefined) {
          if (!Array.isArray(wantToGoIds) || wantToGoIds.some((id) => typeof id !== 'string' || (data && !data.place(id)))) {
            return problem(422, 'invalid-my-places', 'wantToGoIds must be an array of known place ids.');
          }
          wantToGo.set(userId, [...new Set(wantToGoIds)]);
        }

        const current = profiles.get(userId);
        const next = visitedPlaceIds !== undefined
          ? profiles.set(userId, { ...current, visitedPlaceIds: [...new Set(visitedPlaceIds)] })
          : current;

        return json(200, {
          interests: [...next.interests],
          visitedPlaceIds: [...next.visitedPlaceIds],
          wantToGoIds: [...(wantToGo.get(userId) ?? [])]
        });
      }

      return null;
    }
  };
}
