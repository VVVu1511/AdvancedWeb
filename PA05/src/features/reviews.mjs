import { randomUUID } from 'node:crypto';

// Reviews (brief, section 3): members can review places they have checked into.
//   GET    /reviews        : reviews (optional ?placeId=...)
//   POST   /reviews        : { placeId, rating (1-5), comment (1-500 chars) }; 201, or
//                            200 when it replaces the member's earlier review of the place

export const prefix = '/reviews';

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

export function createFeature({ profiles, store, data, now = () => Date.now(), newId = randomUUID }) {
  const reviews = store('reviews');

  return {
    handle({ method, path, query = {}, userId, body }) {
      if (path !== '/reviews') return null;
      if (!userId) return problem(401, 'authentication-required', 'Sign in to submit or view reviews.');

      if (method === 'GET') {
        const all = [...reviews.values()];
        const filtered = query.placeId ? all.filter((r) => r.placeId === query.placeId) : all;
        return json(200, { reviews: filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
      }

      if (method === 'POST') {
        const { placeId, rating, comment } = body || {};
        if (typeof placeId !== 'string' || !placeId || (data && !data.place(placeId))) {
          return problem(422, 'invalid-review', 'placeId must be a known place id.');
        }
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          return problem(422, 'invalid-review', 'rating must be an integer between 1 and 5.');
        }
        if (typeof comment !== 'string' || comment.trim().length === 0 || comment.length > 500) {
          return problem(422, 'invalid-review', 'comment must be 1 to 500 characters.');
        }

        const profile = profiles.get(userId);
        if (!profile.visitedPlaceIds.includes(placeId)) {
          return problem(403, 'check-in-required', 'Check in to this place before reviewing it.');
        }

        const earlier = [...reviews.values()].find((review) => review.by === userId && review.placeId === placeId);
        const review = {
          id: earlier?.id ?? newId(),
          placeId,
          rating,
          comment: comment.trim(),
          by: userId,
          createdAt: new Date(now()).toISOString()
        };
        reviews.set(review.id, review);
        return json(earlier ? 200 : 201, review);
      }

      return null;
    }
  };
}
