import { readFile } from 'node:fs/promises';

// Member profiles for get_profile (brief, section 3: "interests, places
// already visited"). A profile never holds a name, an email or any other
// personal detail, because whatever get_profile returns reaches the model.
// User ids are keys only; get_profile does not return them.

export const INTERESTS = Object.freeze([
  'history', 'culture', 'art', 'architecture', 'religion', 'nature', 'photography', 'food', 'street_food',
  'cafe', 'nightlife', 'shopping', 'entertainment', 'local_life', 'family', 'music', 'view'
]);

const interestSet = new Set(INTERESTS);
const profileKeys = new Set(['userId', 'interests', 'visitedPlaceIds']);

function check(condition, message) { if (!condition) throw new TypeError(message); }

export function createProfileStore(entries, { data } = {}) {
  check(Array.isArray(entries), 'Profiles must be an array.');
  const byUser = new Map();
  for (const [index, entry] of entries.entries()) {
    check(entry && typeof entry === 'object' && !Array.isArray(entry), `Profile ${index} must be an object.`);
    for (const key of Object.keys(entry)) check(profileKeys.has(key), `Profile ${index} has a field that is not allowed: ${key}.`);
    const { userId, interests, visitedPlaceIds } = entry;
    check(typeof userId === 'string' && userId.length > 0 && userId.length <= 64, `Profile ${index} needs a userId.`);
    check(!byUser.has(userId), `Profile ${index} repeats userId ${userId}.`);
    check(Array.isArray(interests) && interests.every((interest) => interestSet.has(interest)) && new Set(interests).size === interests.length, `Profile ${index} has an unknown or repeated interest.`);
    check(Array.isArray(visitedPlaceIds) && visitedPlaceIds.every((placeId) => typeof placeId === 'string' && (!data || data.place(placeId))), `Profile ${index} has an unknown visited place.`);
    byUser.set(userId, { interests: [...interests], visitedPlaceIds: [...new Set(visitedPlaceIds)] });
  }
  return Object.freeze({
    get(userId) {
      const found = byUser.get(userId);
      return { interests: [...(found?.interests ?? [])], visitedPlaceIds: [...(found?.visitedPlaceIds ?? [])] };
    }
  });
}

export async function loadProfiles(filePath, options) {
  const parsed = JSON.parse(await readFile(filePath, 'utf8'));
  check(Array.isArray(parsed?.profiles), 'The profile file must have a profiles array.');
  return createProfileStore(parsed.profiles, options);
}
