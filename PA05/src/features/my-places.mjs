// My places (brief, section 3): each member's saved (want-to-go) and visited (checked-in) places.
//   GET    /my-places      : current member's want-to-go and visited places
//   PUT    /my-places      : update current member's visitedPlaceIds and/or wantToGoIds
//   PUT    /my-places/:id  : { want?: boolean, visited?: boolean } for one place, so two
//                            open tabs never undo each other; a check-in ends the wish
// The answer lists the places with their names and positions, for the map.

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

  function view(userId) {
    const profile = profiles.get(userId);
    const wantToGoIds = [...(wantToGo.get(userId) ?? [])];
    const visitedPlaceIds = [...profile.visitedPlaceIds];
    const places = [...new Set([...visitedPlaceIds, ...wantToGoIds])].map((id) => {
      const place = data?.place(id);
      return place ? { id, name: place.name ?? id, lat: place.lat ?? null, lon: place.lon ?? null } : null;
    }).filter(Boolean);
    return json(200, { interests: [...profile.interests], visitedPlaceIds, wantToGoIds, places });
  }
  const withId = (ids, id, wanted) => (wanted ? [...new Set([...ids, id])] : ids.filter((other) => other !== id));

  return {
    handle({ method, path, userId, body }) {
      const one = /^\/my-places\/([^/]+)$/.exec(path)?.[1];
      if (path !== '/my-places' && !one) return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to view your places.');

      if (one) {
        if (method !== 'PUT') return null;
        if (data && !data.place(one)) return problem(404, 'place-not-found', 'No checked place has this id.');
        const { want, visited } = body || {};
        if ((want === undefined && visited === undefined) || [want, visited].some((flag) => flag !== undefined && typeof flag !== 'boolean')) {
          return problem(422, 'invalid-my-places', 'Give want, visited or both, each true or false.');
        }
        if (visited !== undefined) profiles.set(userId, { visitedPlaceIds: withId(profiles.get(userId).visitedPlaceIds, one, visited) });
        const wish = visited === true ? false : want;
        if (wish !== undefined) wantToGo.set(userId, withId(wantToGo.get(userId) ?? [], one, wish));
        return view(userId);
      }

      if (method === 'GET') return view(userId);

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
        if (visitedPlaceIds !== undefined) profiles.set(userId, { visitedPlaceIds: [...new Set(visitedPlaceIds)] });
        return view(userId);
      }

      return null;
    }
  };
}
