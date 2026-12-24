import { api, detailOf, el, startPage } from '/page-session.mjs';
import { FORM_INTERESTS } from '/trip-request-form.mjs';

const status = document.querySelector('#status');
const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };

function render(profile) {
  const boxes = FORM_INTERESTS.map((interest) => el('input', { type: 'checkbox', value: interest, checked: profile.interests.includes(interest) }));
  const save = el('button', { class: 'primary-button', type: 'submit' }, 'Save interests');
  const form = el('form', { class: 'panel', onsubmit: async (event) => {
    event.preventDefault();
    save.disabled = true;
    const answer = await api('/profile', { method: 'PUT', body: { interests: boxes.filter((box) => box.checked).map((box) => box.value) } });
    save.disabled = false;
    // A refused save keeps the ticks, so nothing has to be chosen again.
    if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return; }
    render(answer.body);
    say(answer.body.interests.length ? 'Saved. Your next plan uses these interests.' : 'Saved. You have no interests now, so plans use only what you add for a trip.', 'alert-success');
  } },
  el('h2', {}, 'Interests'),
  el('div', { class: 'check-grid' }, FORM_INTERESTS.map((interest, index) => el('label', {}, boxes[index], interest.replaceAll('_', ' ')))),
  save);
  const visits = profile.visitedPlaceIds.length;
  document.querySelector('#content').replaceChildren(form, el('section', { class: 'panel' }, el('h2', {}, 'Visited places'),
    el('p', {}, `You have checked in to ${visits} ${visits === 1 ? 'place' : 'places'}. `, el('a', { href: '/my-places.html' }, 'See them on the map'))));
}

startPage({
  title: 'Sign in to set your interests',
  onSignedIn: async () => {
    say('');
    document.querySelector('#content').replaceChildren(); // never the last person's
    const answer = await api('/profile');
    if (answer.ok) render(answer.body); else say(detailOf(answer), 'alert-danger');
  }
});
