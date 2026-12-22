import { INTERESTS } from '../profiles.mjs';

// Travel profiles (brief, section 3): each member's interests and visited places.
//   GET    /profile        : current member's profile
//   PUT    /profile        : update current member's profile

export const prefix = '/profile';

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

export function createFeature({ profiles, data }) {
  return {
    handle({ method, path, userId, body }) {
      if (path !== '/profile') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to view your profile.');

      if (method === 'GET') {
        const profile = profiles.get(userId);
        return json(200, {
          interests: [...profile.interests],
          visitedPlaceIds: [...profile.visitedPlaceIds]
        });
      }

      if (method === 'PUT') {
        const { interests, visitedPlaceIds } = body || {};
        if (!Array.isArray(interests) || !interests.every((i) => INTERESTS.includes(i)) || new Set(interests).size !== interests.length) {
          return problem(422, 'invalid-profile', 'Profile interests must be unique tags from the vocabulary.');
        }
        if (visitedPlaceIds !== undefined) {
          if (!Array.isArray(visitedPlaceIds) || visitedPlaceIds.some((id) => typeof id !== 'string' || (data && !data.place(id)))) {
            return problem(422, 'invalid-profile', 'visitedPlaceIds must be an array of known place ids.');
          }
        }
        const next = profiles.set(userId, { interests, ...(visitedPlaceIds !== undefined ? { visitedPlaceIds } : {}) });
        return json(200, {
          interests: [...next.interests],
          visitedPlaceIds: [...next.visitedPlaceIds]
        });
      }

      return null;
    }
  };
}
