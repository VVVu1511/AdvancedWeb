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

// [['07:30', '11:30'], ['14:00', '26:00']] → '07:30–11:30, 14:00–02:00 (next day)'
export function formatPeriods(periods) {
  if (!Array.isArray(periods) || !periods.length) return 'Closed';
  return periods.map(([opens, closes]) => {
    const end = clock(closes);
    if (end.hours < 24) return `${opens}–${closes}`;
    const next = `${String(end.hours - 24).padStart(2, '0')}:${String(end.minutes).padStart(2, '0')}`;
    return `${opens}–${next} (next day)`;
  }).join(', ');
}

const vnd = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
export const formatVnd = (amount) => (amount === 0 ? 'Free' : `${vnd.format(amount)} ₫`);

export const placeHref = (id) => `/place.html?id=${encodeURIComponent(id)}`;
