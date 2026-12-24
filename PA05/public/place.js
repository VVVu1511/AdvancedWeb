// One place (GET /places/:id): every opening period, the menu with prices and
// the photo credits. Public: no sign-in.
import { mapTile } from './map-tile.mjs';
import { showMemberPart } from './place-member.mjs';
import { formatPeriods, formatVnd, PRICE_LABELS, typeLabel, WEEKDAY_LABELS } from './place-search.mjs';

const $ = (selector) => document.querySelector(selector);
const status = $('#place-status');
const article = $('#place');

const lastSearch = sessionStorage.getItem('pa3.lastSearch');
if (lastSearch) $('#back').href = `/search.html?${lastSearch}`;

function fail(message) {
  status.textContent = message;
  status.className = 'alert alert-danger';
}

function cell(row, text, header = false) {
  const node = document.createElement(header ? 'th' : 'td');
  if (header) node.scope = 'row';
  node.textContent = text;
  row.append(node);
}

function render(place) {
  document.title = `${place.name} | AI Travel Planner`;
  $('#place-meta').textContent = `${typeLabel(place.type)} · ${place.district}`;
  $('#place-name').textContent = place.name;
  if (place.nameEn && place.nameEn !== place.name) $('#place-name-en').textContent = place.nameEn;
  else $('#place-name-en').remove();
  $('#fact-ticket').textContent = formatVnd(place.ticketPriceVnd);
  $('#fact-price').textContent = `${PRICE_LABELS[place.priceLevel] ?? '—'} (${place.priceLevel} of 4)`;
  $('#fact-visit').textContent = `About ${place.typicalDurationMin} min`;
  $('#fact-setting').textContent = place.setting;
  $('#place-description').textContent = place.description ?? '';
  $('#place-address').textContent = place.address ?? '';
  const map = $('#place-map');
  const mapView = $('#place-map-view');
  if (Number.isFinite(place.lat) && Number.isFinite(place.lon)) {
    map.href = `https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lon}#map=17/${place.lat}/${place.lon}`;
    const zoom = 16;
    const n = 2 ** zoom;
    const xExact = ((place.lon + 180) / 360) * n;
    const latRad = (place.lat * Math.PI) / 180;
    const yExact = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    const tx = Math.floor(xExact);
    const ty = Math.floor(yExact);
    // From tile.openstreetmap.org, or through our server when that fails.
    const tile = mapTile(`${zoom}/${tx}/${ty}`, { alt: `OpenStreetMap tile for ${place.name}`, onMissing: () => mapView.after('The map picture could not be loaded. The link above opens the map.') });
    tile.className = 'place-map-tile';
    const pin = document.createElement('span');
    pin.className = 'place-map-pin';
    pin.title = place.name;
    pin.style.left = `${((xExact - tx) * 100).toFixed(2)}%`;
    pin.style.top = `${((yExact - ty) * 100).toFixed(2)}%`;
    mapView.append(tile, pin);
    mapView.hidden = false;
  } else {
    map.remove();
    mapView.remove();
  }

  const tags = $('#place-tags');
  for (const interest of place.interests) {
    const tag = document.createElement('li');
    tag.textContent = interest.replaceAll('_', ' ');
    tags.append(tag);
  }

  const hours = $('#place-hours');
  for (const [day, label] of Object.entries(WEEKDAY_LABELS)) {
    const row = document.createElement('tr');
    cell(row, label, true);
    cell(row, formatPeriods(place.openingHours[day]));
    if (!place.openingHours[day]?.length) row.className = 'closed';
    hours.append(row);
  }
  $('#place-hours-note').textContent = place.openingHoursNote ?? '';

  const menu = $('#place-menu');
  if (!place.menu.length) {
    const row = document.createElement('tr');
    const empty = document.createElement('td');
    empty.colSpan = 3;
    empty.textContent = 'No priced items.';
    row.append(empty);
    menu.append(row);
  }
  for (const item of place.menu) {
    const row = document.createElement('tr');
    cell(row, item.name);
    cell(row, item.kind ?? '');
    cell(row, formatVnd(item.priceVnd));
    menu.append(row);
  }

  const gallery = $('#place-gallery');
  const photos = $('#place-photos');
  if (place.photos.length) {
    for (const photo of place.photos) {
      const figure = document.createElement('figure');
      figure.className = 'place-photo-card';
      const img = document.createElement('img');
      img.src = photo.src;
      img.alt = `${place.name} (${photo.author})`;
      img.loading = 'lazy';
      const cap = document.createElement('figcaption');
      const link = document.createElement('a');
      link.href = photo.page;
      link.rel = 'noreferrer';
      link.textContent = `Photo by ${photo.author}`;
      cap.append(link, `, ${photo.license}`);
      figure.append(img, cap);
      gallery.append(figure);

      const item = document.createElement('li');
      const listLink = document.createElement('a');
      listLink.href = photo.page;
      listLink.rel = 'noreferrer';
      listLink.textContent = `Photo by ${photo.author}`;
      item.append(listLink, `, ${photo.license}`);
      photos.append(item);
    }
  } else {
    $('#photo-section').remove();
    const img = document.createElement('img');
    img.src = place.placeholder;
    img.alt = `${typeLabel(place.type)} placeholder for ${place.name}`;
    img.className = 'place-placeholder-img';
    gallery.append(img);
  }

  status.hidden = true;
  article.hidden = false;
  showMemberPart(place, $('#place-member'));
}

async function load() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) {
    fail('No place was chosen. Go back to search and open a place.');
    return;
  }
  try {
    const response = await fetch(`/places/${encodeURIComponent(id)}`);
    const body = await response.json();
    if (response.status === 404) fail('No checked place has this id. It may have been removed from the data.');
    else if (!response.ok) fail(body.detail ?? 'The place could not be loaded.');
    else render(body);
  } catch {
    fail('The server could not be reached. Try again.');
  }
}

load();
