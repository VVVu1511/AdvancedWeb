// Place search (GET /places). Public: no sign-in. The filters live in the
// page URL, so a search can be shared, reloaded and returned to from a
// place's page.
import { changeAction, formatVnd, openPeriodLabel, placeHref, PRICE_LABELS, readSearchQuery, searchQuery, SEARCH_FIELDS, typeLabel, WEEKDAY_LABELS } from './place-search.mjs';

const form = document.querySelector('#search-form');
const error = document.querySelector('#search-error');
const status = document.querySelector('#search-status');
const results = document.querySelector('#results');
const template = document.querySelector('#place-card-template');
let optionsFilled = false;
let controller = null;

function fields() {
  return Object.fromEntries(SEARCH_FIELDS.map((key) => [key, form.elements[key].value]));
}

function setFields(values) {
  for (const key of SEARCH_FIELDS) form.elements[key].value = values[key] ?? '';
}

function fillOptions(options) {
  if (optionsFilled) return;
  for (const type of options.types) form.elements.type.append(new Option(typeLabel(type), type));
  for (const district of options.districts) form.elements.district.append(new Option(district, district));
  optionsFilled = true;
}

function card(place, day) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.querySelector('.place-meta').textContent = `${typeLabel(place.type)} · ${place.district}`;
  const link = node.querySelector('.place-name a');
  link.href = placeHref(place.id);
  link.textContent = place.name;
  const english = node.querySelector('.place-name-en');
  if (place.nameEn && place.nameEn !== place.name) english.textContent = place.nameEn;
  else english.remove();
  if (day && place.openPeriod) {
    const hours = node.querySelector('.place-hours');
    hours.textContent = openPeriodLabel(place.openPeriod, day);
    hours.hidden = false;
  }
  node.querySelector('.fact-ticket').textContent = formatVnd(place.ticketPriceVnd);
  node.querySelector('.fact-price').textContent = PRICE_LABELS[place.priceLevel] ?? '—';
  node.querySelector('.fact-visit').textContent = `${place.typicalDurationMin} min, ${place.setting}`;
  const tags = node.querySelector('.tag-list');
  for (const interest of place.interests) {
    const tag = document.createElement('li');
    tag.textContent = interest.replaceAll('_', ' ');
    tags.append(tag);
  }
  return node;
}

function render(body, values) {
  results.replaceChildren(...body.places.map((place) => card(place, values.day)));
  const filtered = SEARCH_FIELDS.some((key) => values[key]);
  if (!body.count) status.textContent = 'No place matches these filters. Remove a filter to see more.';
  else if (!filtered) status.textContent = `All ${body.count} places.`;
  else status.textContent = `${body.count} ${body.count === 1 ? 'place matches' : 'places match'}.`;
  if (values.day && values.time) status.textContent += ` Open ${WEEKDAY_LABELS[values.day]} at ${values.time}, Vietnam time.`;
}

async function search(values) {
  const built = searchQuery(values);
  if (!built.ok) {
    error.textContent = built.error;
    error.hidden = false;
    return;
  }
  error.hidden = true;
  controller?.abort();
  const mine = new AbortController();
  controller = mine;
  results.setAttribute('aria-busy', 'true');
  status.textContent = 'Searching…';
  try {
    const response = await fetch(`/places${built.query ? `?${built.query}` : ''}`, { signal: mine.signal });
    const body = await response.json();
    if (!response.ok) {
      error.textContent = body.detail ?? 'The search could not run. Check the filters.';
      error.hidden = false;
      status.textContent = '';
      return;
    }
    fillOptions(body.options);
    setFields(values);
    render(body, values);
    history.replaceState(null, '', built.query ? `?${built.query}` : location.pathname);
    sessionStorage.setItem('pa3.lastSearch', built.query);
  } catch (failure) {
    if (failure?.name === 'AbortError') return;
    status.textContent = 'The server could not be reached. Try again.';
  } finally {
    // A search a newer one replaced leaves the busy state to the newer one.
    if (controller === mine) results.removeAttribute('aria-busy');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  search(fields());
});

// The lists and the time search as soon as they change; the name waits for
// Search or Enter. A day or time alone asks for the other.
form.addEventListener('change', (event) => {
  const values = fields();
  const action = changeAction(event.target.name, values);
  if (action.hint) {
    error.textContent = action.hint;
    error.hidden = false;
    (values.day ? form.elements.time : form.elements.day).focus();
    return;
  }
  if (action.search) search(values);
});

document.querySelector('#clear-search').addEventListener('click', () => {
  form.reset();
  search(fields());
});

search(readSearchQuery(location.search));
