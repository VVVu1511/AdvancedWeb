// Place search and place detail (rubric criterion 1), read-only and public:
// the place data holds nothing personal, and the same 150 checked places are
// in the repository.
//
//   GET /places?type&district&day&time&priceLevel&q
//     → 200 { count, places: [summary], options: { types, districts } }
//   GET /places/:id → 200 detail with the menu, every opening period and the
//     photo credits, or 404
//
// "Open at" takes a weekday and a time, as the rubric asks. The server puts
// them on a fixed week with no holiday and asks contract C4's isOpenAt, so
// every opening period counts: a midday break, a closed day, a period that
// runs past midnight into the next day. Only places the agent may use
// (hours, ticket price and menu) are ever listed.

import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { decodeSegment } from './path-segment.mjs';

const publicImagesDir = new URL('../public/images/', import.meta.url);

const problemBase = 'https://ai-travel-planner.example/problems/';
export const PLACE_TYPES = Object.freeze([
  'museum', 'landmark', 'religious_site', 'park_nature', 'entertainment', 'art_culture',
  'shopping_mall', 'market', 'street_food', 'restaurant', 'cafe', 'nightlife'
]);
export const WEEKDAYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const QUERY_KEYS = new Set(['type', 'district', 'day', 'time', 'priceLevel', 'q']);
// Monday 7 to Sunday 13 December 2026: a week with no public holiday.
const REFERENCE_MONDAY = Date.UTC(2026, 11, 7);
const MAX_QUERY = 80;

// The data does not change while the server runs, so a good answer may be
// kept for five minutes; an error is never cached.
function json(status, body) {
  return { status, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' }, body };
}

function problem(status, type, detail, extra = {}) {
  return { status, headers: { 'content-type': 'application/problem+json' }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail, ...extra } };
}

const invalid = (field, detail) => problem(422, 'invalid-place-search', detail, { field });
const normalise = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');

const minutesOf = (clock) => {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
};

// The opening period that covers a weekday and time: one of that day's, or a
// period of the day before that runs past midnight (closes after 24:00).
export function openPeriod(openingHours, day, time) {
  const at = minutesOf(time);
  const covers = (periods, shift) => (periods ?? []).find(([opens, closes]) => at + shift >= minutesOf(opens) && at + shift < minutesOf(closes));
  const today = covers(openingHours?.[day], 0);
  if (today) return { day, opens: today[0], closes: today[1] };
  const before = WEEKDAYS[(WEEKDAYS.indexOf(day) + 6) % 7];
  const late = covers(openingHours?.[before], 24 * 60);
  return late ? { day: before, opens: late[0], closes: late[1] } : null;
}

export function referenceInstant(day, time) {
  const date = new Date(REFERENCE_MONDAY + WEEKDAYS.indexOf(day) * 86_400_000).toISOString().slice(0, 10);
  return `${date}T${time}:00+07:00`;
}

function summary(place, day, time) {
  return {
    id: place.id,
    name: place.name,
    nameEn: place.name_en ?? null,
    type: place.category,
    district: place.district,
    priceLevel: place.price_level,
    ticketPriceVnd: place.ticket_price_vnd,
    setting: place.indoor_outdoor,
    typicalDurationMin: place.typical_duration_min,
    interests: [...(place.interests ?? [])],
    ...(day ? { hoursOnDay: structuredClone(place.opening_hours?.[day] ?? []), openPeriod: openPeriod(place.opening_hours, day, time) } : {})
  };
}

function detail(place, menu) {
  return {
    ...summary(place),
    address: place.address ?? null,
    description: place.description ?? null,
    lat: place.lat ?? null,
    lon: place.lon ?? null,
    openingHours: Object.fromEntries(WEEKDAYS.map((day) => [day, structuredClone(place.opening_hours?.[day] ?? [])])),
    openingHoursNote: place.opening_hours_note ?? null,
    menu: menu.map((item) => ({ id: item.item_id, name: item.name, kind: item.kind ?? null, priceVnd: item.price_vnd })),
    placeholder: `/images/placeholder-${place.category}.svg`,
    photos: (place.images ?? [])
      .filter((image) =>
        image.author &&
        image.license &&
        !/chưa rõ|unknown/i.test(image.license) &&
        /^https:\/\/commons\.wikimedia\.org\//.test(image.page ?? '') &&
        image.file &&
        existsSync(new URL(basename(image.file), publicImagesDir))
      )
      .map((image) => ({
        src: `/images/${basename(image.file)}`,
        author: image.author,
        license: image.license,
        licenseUrl: image.license_url ?? null,
        page: image.page
      }))
  };
}

// The checked filters, or a 422 naming the first bad field.
function readQuery(query, districts) {
  for (const key of Object.keys(query)) if (!QUERY_KEYS.has(key)) return { error: invalid(key, `Unknown filter ${key}. Use type, district, day and time, priceLevel or q.`) };
  const filters = {};
  if (query.type !== undefined && query.type !== '') {
    if (!PLACE_TYPES.includes(query.type)) return { error: invalid('type', `type must be one of ${PLACE_TYPES.join(', ')}.`) };
    filters.type = query.type;
  }
  if (query.district !== undefined && query.district !== '') {
    if (query.district.length > MAX_QUERY) return { error: invalid('district', 'district is too long.') };
    filters.district = normalise(query.district);
    if (!districts.some((district) => normalise(district) === filters.district)) filters.unknownDistrict = true;
  }
  if (query.priceLevel !== undefined && query.priceLevel !== '') {
    if (!/^[1-4]$/.test(query.priceLevel)) return { error: invalid('priceLevel', 'priceLevel must be 1, 2, 3 or 4.') };
    filters.priceLevel = Number(query.priceLevel);
  }
  const hasDay = query.day !== undefined && query.day !== '';
  const hasTime = query.time !== undefined && query.time !== '';
  if (hasDay && !WEEKDAYS.includes(query.day)) return { error: invalid('day', `day must be one of ${WEEKDAYS.join(', ')}.`) };
  if (hasTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(query.time)) return { error: invalid('time', 'time must be HH:MM, from 00:00 to 23:59.') };
  if (hasDay && !hasTime) return { error: invalid('time', 'Choose a time with the day.') };
  if (hasTime && !hasDay) return { error: invalid('day', 'Choose a day with the time.') };
  if (hasDay) filters.openAt = { day: query.day, time: query.time, instant: referenceInstant(query.day, query.time) };
  if (query.q !== undefined && query.q !== '') {
    if (query.q.length > MAX_QUERY) return { error: invalid('q', `q is at most ${MAX_QUERY} characters.`) };
    filters.q = normalise(query.q);
  }
  return { filters };
}

export function createPlacesApi({ catalog }) {
  if (!catalog || typeof catalog.search !== 'function') throw new TypeError('The places API needs the catalog.');
  const all = catalog.search();
  const options = Object.freeze({
    types: [...PLACE_TYPES],
    districts: [...new Set(all.map((place) => place.district))].sort((first, second) => first.localeCompare(second, 'vi'))
  });

  return Object.freeze({
    handle({ method, path, query = {} }) {
      if (path !== '/places' && !path.startsWith('/places/')) return null;
      if (method !== 'GET') return problem(405, 'method-not-allowed', 'Places are read-only.');
      if (path === '/places') {
        const { filters, error } = readQuery(query, options.districts);
        if (error) return error;
        const places = filters.unknownDistrict ? [] : catalog.search({ type: filters.type, priceLevel: filters.priceLevel, openAt: filters.openAt?.instant })
          .filter((place) => !filters.district || normalise(place.district) === filters.district)
          .filter((place) => !filters.q || normalise(place.name).includes(filters.q) || normalise(place.name_en).includes(filters.q))
          .sort((first, second) => first.name.localeCompare(second.name, 'vi') || first.id.localeCompare(second.id))
          .map((place) => summary(place, filters.openAt?.day, filters.openAt?.time));
        return json(200, { count: places.length, places, options: structuredClone(options) });
      }
      const match = /^\/places\/([^/]+)$/.exec(path);
      const id = match ? decodeSegment(match[1]) : null;
      const place = id ? catalog.detail(id) : null;
      if (!place) return problem(404, 'place-not-found', 'No checked place has that id.');
      return json(200, detail(place, catalog.menu(place.id) ?? []));
    }
  });
}

