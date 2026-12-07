import { readFile } from 'node:fs/promises';

function minuteOfDay(isoTime) {
  const date = new Date(isoTime);
  if (Number.isNaN(date.valueOf())) return null;
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

function weekday(isoTime) {
  const date = new Date(isoTime);
  return Number.isNaN(date.valueOf()) ? null : date.getUTCDay();
}

function instant(isoTime) {
  if (typeof isoTime !== 'string') return null;
  const date = new Date(isoTime);
  return Number.isNaN(date.valueOf()) ? null : date.valueOf();
}

function hasUsableOpeningHours(hours) {
  return Object.entries(hours).some(([day, periods]) => /^[0-6]$/.test(day) && Array.isArray(periods) && periods.some((period) => Array.isArray(period) && period.length === 2 && Number.isInteger(period[0]) && Number.isInteger(period[1]) && period[0] >= 0 && period[1] <= 1440 && period[0] < period[1]));
}

export function isEligiblePlace(place) {
  return Boolean(place && typeof place.id === 'string' && place.id && Number.isInteger(place.ticketPriceVnd) && place.ticketPriceVnd >= 0 && place.hours && typeof place.hours === 'object' && hasUsableOpeningHours(place.hours) && Array.isArray(place.menu) && place.menu.length > 0 && place.menu.every((item) => typeof item?.id === 'string' && item.id && Number.isInteger(item.priceVnd) && item.priceVnd >= 0));
}

export function isOpenAt(place, isoTime) {
  const day = weekday(isoTime);
  const minute = minuteOfDay(isoTime);
  if (day === null || minute === null || !isEligiblePlace(place)) return false;
  return (place.hours[String(day)] ?? []).some((period) => Array.isArray(period) && period.length === 2 && Number.isInteger(period[0]) && Number.isInteger(period[1]) && minute >= period[0] && minute < period[1]);
}

export async function loadDataset(filePath) {
  const dataset = JSON.parse(await readFile(filePath, 'utf8'));
  if (!dataset || typeof dataset.version !== 'string' || !dataset.version || !Array.isArray(dataset.places)) throw new Error('Dataset must contain a non-empty version and a places array.');
  return dataset;
}

export function createCatalog(dataset) {
  if (!dataset || typeof dataset.version !== 'string' || !Array.isArray(dataset.places)) throw new TypeError('A versioned dataset is required.');
  const places = new Map(dataset.places.map((place) => [place.id, place]));
  return {
    version: dataset.version,
    search(filters = {}) {
      return [...places.values()].filter((place) => isEligiblePlace(place)).filter((place) => {
        if (filters.type && place.type !== filters.type) return false;
        if (filters.district && String(place.district) !== String(filters.district)) return false;
        if (filters.priceLevel !== undefined && place.priceLevel !== filters.priceLevel) return false;
        return !filters.openAt || isOpenAt(place, filters.openAt);
      }).map(({ menu, ...place }) => place);
    },
    detail(placeId) {
      const place = places.get(placeId);
      return isEligiblePlace(place) ? structuredClone(place) : null;
    },
    menu(placeId) {
      const place = places.get(placeId);
      return isEligiblePlace(place) ? structuredClone(place.menu) : null;
    },
    place(placeId) { return places.get(placeId) ?? null; },
    travelMinutes(fromPlaceId, toPlaceId) { return fromPlaceId === toPlaceId ? 0 : dataset.travelMinutes?.[`${fromPlaceId}:${toPlaceId}`] ?? null; },
    weatherAt(isoTime) {
      const requestedInstant = instant(isoTime);
      if (requestedInstant === null) return null;
      return dataset.weather?.find((entry) => instant(entry.at) === requestedInstant) ?? null;
    }
  };
}
