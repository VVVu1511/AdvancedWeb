import { loadPlaceData } from './place-data.mjs';
import { isOpenAt } from './vn-time.mjs';

function normalise(value) { return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
export async function loadDataset(directory) { return loadPlaceData(directory); }
export function isEligiblePlace(place, data) { return Boolean(place && data?.isEligible(place.id)); }
export function createCatalog(data, { weather = null } = {}) {
  if (!data || !Array.isArray(data.places) || typeof data.place !== 'function') throw new TypeError('Published place data is required.');
  return { search(filters = {}) { return data.eligiblePlaces().filter((place) => (!filters.category || place.category === filters.category) && (!filters.type || place.category === filters.type) && (!filters.district || normalise(place.district).includes(normalise(filters.district))) && (filters.priceLevel === undefined || place.price_level === filters.priceLevel) && (!filters.openAt || isOpenAt(place.opening_hours, filters.openAt))).map((place) => structuredClone(place)); }, detail: (id) => data.isEligible(id) ? structuredClone(data.place(id)) : null, menu: (id) => data.isEligible(id) ? structuredClone(data.menuOf(id)) : null, place: (id) => data.place(id), travelMinutes: (from, to) => data.travelMinutes(from, to), weatherAt: (iso) => weather?.rainProbabilityAt(iso) ?? null, data };
}
