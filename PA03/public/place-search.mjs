// Pure helpers for the search and place pages (GET /places, GET /places/:id).
// The pages write every value with textContent; nothing here builds HTML.

export const SEARCH_FIELDS = Object.freeze(['q', 'type', 'district', 'day', 'time', 'priceLevel']);

export const WEEKDAY_LABELS = Object.freeze({
  mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday'
});

const TYPE_LABELS = Object.freeze({
  museum: 'Museum',
  landmark: 'Landmark',
  religious_site: 'Religious site',
  park_nature: 'Park and nature',
  entertainment: 'Entertainment',
  art_culture: 'Art and culture',
  shopping_mall: 'Shopping mall',
  market: 'Market',
  street_food: 'Street food',
  restaurant: 'Restaurant',
  cafe: 'Café',
  nightlife: 'Nightlife'
});

export const PRICE_LABELS = Object.freeze({ 1: 'Budget', 2: 'Moderate', 3: 'Pricey', 4: 'Upscale' });

export const typeLabel = (type) => TYPE_LABELS[type] ?? String(type ?? '').replaceAll('_', ' ');

// fields: strings from the search form. Returns { ok, query } or { ok, error }.
export function searchQuery(fields) {
  const values = Object.fromEntries(SEARCH_FIELDS.map((key) => [key, String(fields?.[key] ?? '').trim()]));
  if (values.day && !values.time) return { ok: false, error: 'Choose a time to go with the day.' };
  if (values.time && !values.day) return { ok: false, error: 'Choose a day to go with the time.' };
  const params = new URLSearchParams();
  for (const key of SEARCH_FIELDS) if (values[key]) params.set(key, values[key]);
  return { ok: true, query: params.toString() };
}

// The form fields from a page's query string; unknown keys are dropped.
export function readSearchQuery(search) {
  const params = new URLSearchParams(search);
  return Object.fromEntries(SEARCH_FIELDS.map((key) => [key, params.get(key) ?? '']));
}

const clock = (text) => {
  const [hours, minutes] = text.split(':').map(Number);
  return { hours, minutes };
};

const nextDayClock = (closes) => {
  const end = clock(closes);
  return `${String(end.hours - 24).padStart(2, '0')}:${String(end.minutes).padStart(2, '0')}`;
};

const allDay = (opens, closes) => opens === '00:00' && closes === '24:00';

// The end of a period: 'midnight' at 24:00, the next day's time after it.
const endLabel = (closes) => {
  if (closes === '24:00') return 'midnight';
  return clock(closes).hours >= 24 ? `${nextDayClock(closes)} (next day)` : closes;
};

// [['07:30', '11:30'], ['14:00', '26:00']] → '07:30–11:30, 14:00–02:00 (next day)'
export function formatPeriods(periods) {
  if (!Array.isArray(periods) || !periods.length) return 'Closed';
  return periods.map(([opens, closes]) => {
    if (allDay(opens, closes)) return 'Open 24 hours';
    return `${opens}–${endLabel(closes)}`;
  }).join(', ');
}

// openPeriod from GET /places: { day, opens, closes }, closes past 24:00 when
// it runs into the next day. searchedDay is the day the user asked about.
export function openPeriodLabel(period, searchedDay) {
  const label = WEEKDAY_LABELS[period.day];
  if (period.day !== searchedDay) return `Open since ${label} ${period.opens}, until ${nextDayClock(period.closes)}`;
  if (allDay(period.opens, period.closes)) return `Open all day ${label}`;
  return `Open ${label} ${period.opens}–${endLabel(period.closes)}`;
}

// What a change to one field does: the lists and the time search at once,
// the name waits for Search, and a day or time alone asks for the other.
export function changeAction(field, values) {
  if (!['type', 'district', 'priceLevel', 'day', 'time'].includes(field)) return { search: false };
  if (values.day && !values.time) return { search: false, hint: `Choose a time to go with ${WEEKDAY_LABELS[values.day]}.` };
  if (values.time && !values.day) return { search: false, hint: 'Choose a day to go with the time.' };
  return { search: true };
}

const vnd = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
export const formatVnd = (amount) => (amount === 0 ? 'Free' : `${vnd.format(amount)} ₫`);

export const placeHref = (id) => `/place.html?id=${encodeURIComponent(id)}`;
