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

// With a storage (a JsonMapStore), set() keeps a member's own profile there and
// it wins over the seed entry, also after a restart.
export function createProfileStore(entries, { data, storage = null } = {}) {
  check(Array.isArray(entries), 'Profiles must be an array.');
  const byUser = new Map();
  function read(entry, index) {
    check(entry && typeof entry === 'object' && !Array.isArray(entry), `Profile ${index} must be an object.`);
    for (const key of Object.keys(entry)) check(profileKeys.has(key), `Profile ${index} has a field that is not allowed: ${key}.`);
    const { userId, interests, visitedPlaceIds } = entry;
    check(typeof userId === 'string' && userId.length > 0 && userId.length <= 64, `Profile ${index} needs a userId.`);
    check(Array.isArray(interests) && interests.every((interest) => interestSet.has(interest)) && new Set(interests).size === interests.length, `Profile ${index} has an unknown or repeated interest.`);
    check(Array.isArray(visitedPlaceIds) && visitedPlaceIds.every((placeId) => typeof placeId === 'string' && (!data || data.place(placeId))), `Profile ${index} has an unknown visited place.`);
    return { interests: [...interests], visitedPlaceIds: [...new Set(visitedPlaceIds)] };
  }
  for (const [index, entry] of entries.entries()) {
    const profile = read(entry, index);
    check(!byUser.has(entry.userId), `Profile ${index} repeats userId ${entry.userId}.`);
    byUser.set(entry.userId, profile);
  }
  return Object.freeze({
    get(userId) {
      const found = storage?.get(userId) ?? byUser.get(userId);
      return { interests: [...(found?.interests ?? [])], visitedPlaceIds: [...(found?.visitedPlaceIds ?? [])] };
    },
    // Changes the fields given and keeps the others. Throws a TypeError on a
    // tag outside the vocabulary or an unknown place.
    set(userId, changes) {
      const next = read({ ...this.get(userId), ...changes, userId }, userId);
      if (storage) storage.set(userId, next);
      else byUser.set(userId, next);
      return this.get(userId);
    }
  });
}

export async function loadProfiles(filePath, options) {
  const parsed = JSON.parse(await readFile(filePath, 'utf8'));
  check(Array.isArray(parsed?.profiles), 'The profile file must have a profiles array.');
  return createProfileStore(parsed.profiles, options);
}
