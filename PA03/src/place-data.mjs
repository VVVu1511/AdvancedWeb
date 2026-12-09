import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hasOpeningPeriods } from './vn-time.mjs';

// Loads the product owners' place data (atp-data-export) in memory.
//
// The published files are never rewritten or converted on disk: the rubric
// compares them byte-for-byte. Records keep the published field names
// (ticket_price_vnd, opening_hours, indoor_outdoor, item_id, price_vnd...), so
// code, prompts, logs and the product owners' README all use one vocabulary.
// Every record is deep-frozen; callers that need to change one must copy it.

export class PlaceDataError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PlaceDataError';
  }
}

const files = Object.freeze({ places: 'places.json', menuItems: 'menu_items.json', travelMatrix: 'travel_time_matrix.json' });

function fail(message) { throw new PlaceDataError(message); }
function isNonEmptyString(value) { return typeof value === 'string' && value.length > 0; }
function isNonNegativeInteger(value) { return Number.isInteger(value) && value >= 0; }

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function checkPlaces(places) {
  if (!Array.isArray(places) || places.length === 0) fail('places.json must be a non-empty array.');
  const ids = new Set();
  for (const [index, place] of places.entries()) {
    if (!place || typeof place !== 'object' || !isNonEmptyString(place.id)) fail(`Place ${index} has no id.`);
    if (ids.has(place.id)) fail(`Duplicate place id ${place.id}.`);
    ids.add(place.id);
    if (!isNonEmptyString(place.name) || !isNonEmptyString(place.category) || !isNonEmptyString(place.district)) fail(`Place ${place.id} needs a name, category and district.`);
    if (!['indoor', 'outdoor'].includes(place.indoor_outdoor)) fail(`Place ${place.id} must be indoor or outdoor.`);
  }
  return ids;
}

function checkMenuItems(menuItems, placeIds) {
  if (!Array.isArray(menuItems)) fail('menu_items.json must be an array.');
  const ids = new Set();
  for (const [index, item] of menuItems.entries()) {
    if (!item || typeof item !== 'object' || !isNonEmptyString(item.item_id)) fail(`Menu item ${index} has no item_id.`);
    if (ids.has(item.item_id)) fail(`Duplicate menu item id ${item.item_id}.`);
    ids.add(item.item_id);
    if (!placeIds.has(item.place_id)) fail(`Menu item ${item.item_id} refers to unknown place ${item.place_id}.`);
    if (!isNonNegativeInteger(item.price_vnd)) fail(`Menu item ${item.item_id} must have a non-negative integer price_vnd.`);
  }
}

function checkTravelMatrix(matrix, placeIds) {
  if (!matrix || typeof matrix !== 'object' || !Array.isArray(matrix.place_ids) || !Array.isArray(matrix.minutes)) fail('travel_time_matrix.json needs place_ids and minutes.');
  const size = matrix.place_ids.length;
  const indexed = new Set(matrix.place_ids);
  if (indexed.size !== size) fail('The travel matrix lists a place twice.');
  for (const id of placeIds) if (!indexed.has(id)) fail(`The travel matrix has no row for place ${id}.`);
  if (matrix.minutes.length !== size || matrix.minutes.some((row) => !Array.isArray(row) || row.length !== size || row.some((minutes) => !isNonNegativeInteger(minutes)))) {
    fail('The travel matrix minutes must be a square matrix of non-negative integers.');
  }
}

export function createPlaceData({ places, menuItems, travelMatrix }) {
  const placeIds = checkPlaces(places);
  checkMenuItems(menuItems, placeIds);
  checkTravelMatrix(travelMatrix, placeIds);

  const frozenPlaces = deepFreeze(structuredClone(places));
  const frozenItems = deepFreeze(structuredClone(menuItems));
  const frozenMatrix = deepFreeze(structuredClone(travelMatrix));
  const placeById = new Map(frozenPlaces.map((place) => [place.id, place]));
  const itemById = new Map(frozenItems.map((item) => [item.item_id, item]));
  const menuByPlace = new Map(frozenPlaces.map((place) => [place.id, []]));
  for (const item of frozenItems) menuByPlace.get(item.place_id).push(item);
  for (const [placeId, items] of menuByPlace) menuByPlace.set(placeId, Object.freeze(items));
  const matrixIndex = new Map(frozenMatrix.place_ids.map((id, index) => [id, index]));

  // Candidate rule (brief section 6, product owner decision 1): a place needs
  // opening hours, a ticket price (0 = free) and at least one menu item.
  const eligible = new Set(frozenPlaces
    .filter((place) => hasOpeningPeriods(place.opening_hours) && isNonNegativeInteger(place.ticket_price_vnd) && menuByPlace.get(place.id).length > 0)
    .map((place) => place.id));

  return Object.freeze({
    places: frozenPlaces,
    place(placeId) { return placeById.get(placeId) ?? null; },
    menuOf(placeId) { return menuByPlace.get(placeId) ?? Object.freeze([]); },
    item(itemId) { return itemById.get(itemId) ?? null; },
    isEligible(placeId) { return eligible.has(placeId); },
    eligiblePlaces() { return frozenPlaces.filter((place) => eligible.has(place.id)); },
    // Minutes by motorbike from one place to another, in that direction.
    // The published matrix is asymmetric, so never look up the reverse pair.
    travelMinutes(fromPlaceId, toPlaceId) {
      const from = matrixIndex.get(fromPlaceId);
      const to = matrixIndex.get(toPlaceId);
      return from === undefined || to === undefined ? null : frozenMatrix.minutes[from][to];
    }
  });
}

export async function loadPlaceData(directory) {
  const read = async (file) => {
    try {
      return JSON.parse(await readFile(join(directory, file), 'utf8'));
    } catch (error) {
      throw new PlaceDataError(`Cannot read ${file} from ${directory}: ${error.message}`);
    }
  };
  return createPlaceData({ places: await read(files.places), menuItems: await read(files.menuItems), travelMatrix: await read(files.travelMatrix) });
}
