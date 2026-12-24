import { api, detailOf, el, startPage } from '/page-session.mjs';
import { visitMap } from '/visit-map.mjs';

const status = document.querySelector('#status');
const content = document.querySelector('#content');
const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };
let choices = [];
let shown = null;
let chosen = ''; // the place picked in the list stays picked after a change

async function change(button, id, body, message) {
  button.disabled = true;
  const answer = await api(`/my-places/${encodeURIComponent(id)}`, { method: 'PUT', body });
  button.disabled = false;
  if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return; }
  render(answer.body);
  say(message, 'alert-success');
}

const link = (place) => el('a', { href: `/place.html?id=${encodeURIComponent(place.id)}` }, place.name);
const button = (text, onclick, kind = 'secondary-button') => { const node = el('button', { class: kind, type: 'button' }, text); node.addEventListener('click', () => onclick(node)); return node; };

function adder() {
  const select = el('select', { name: 'place' }, choices.map((place) => el('option', { value: place.id }, place.name)));
  if (chosen) select.value = chosen;
  select.addEventListener('change', () => { chosen = select.value; });
  const name = () => select.selectedOptions[0].textContent;
  return el('section', { class: 'panel' }, el('h2', {}, 'Add a place'),
    choices.length
      ? el('div', { class: 'field-row' }, el('label', {}, 'Place', select),
        button('I want to go', (node) => change(node, select.value, { want: true }, `${name()} is on your list.`)),
        button('Check in', (node) => change(node, select.value, { visited: true }, `You checked in to ${name()}. You can review it now.`), 'primary-button'))
      : el('p', {}, 'The list of places could not be loaded. Open a place from the search page to add it.'));
}

function render(mine) {
  shown = mine;
  const byId = new Map(mine.places.map((place) => [place.id, place]));
  const pick = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  const [wanted, visited] = [pick(mine.wantToGoIds), pick(mine.visitedPlaceIds)];
  const width = Math.max(240, Math.min(900, content.clientWidth - 42));
  content.replaceChildren(adder(),
    el('section', { class: 'panel' }, el('h2', {}, `Want to go (${wanted.length})`),
      wanted.length ? el('ul', { class: 'place-list' }, wanted.map((place) => el('li', { class: 'actions' }, link(place),
        button('Check in', (node) => change(node, place.id, { visited: true }, `You checked in to ${place.name}. You can review it now.`)),
        button('Remove', (node) => change(node, place.id, { want: false }, `${place.name} is off your list.`), 'text-button')))) : el('p', {}, 'Nothing yet. Add a place above.')),
    el('section', { class: 'panel' }, el('h2', {}, `Map of your visits (${visited.length})`),
      visited.length ? [visitMap(visited, width), el('ol', { class: 'place-list' }, visited.map((place) => el('li', {}, el('span', { class: 'actions' }, link(place),
        el('a', { href: `/place.html?id=${encodeURIComponent(place.id)}#reviews` }, 'Review'),
        button('Undo the check-in', (node) => change(node, place.id, { visited: false }, `Your check-in to ${place.name} is undone.`), 'text-button')))))] : el('p', {}, 'Check in to a place and it shows on the map here.')));
}

// Only a new width needs a new map: a phone also reports a resize when it
// hides its address bar while scrolling.
let resizing;
let drawnWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === drawnWidth) return;
  drawnWidth = window.innerWidth;
  clearTimeout(resizing);
  resizing = setTimeout(() => { if (shown) render(shown); }, 200);
});

startPage({
  title: 'Sign in to see your places',
  onSignedIn: async () => {
    say('');
    shown = null;
    chosen = '';
    content.replaceChildren();
    const [mine, places] = await Promise.all([api('/my-places'), api('/places')]);
    choices = places.ok ? places.body.places : [];
    if (mine.ok) render(mine.body); else say(detailOf(mine), 'alert-danger');
  }
});
