import { api, detailOf, el, startPage } from '/page-session.mjs';

const $ = (selector) => document.querySelector(selector);
const status = $('#status');
const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };
const REASONS = { harassment: 'Harassment', 'fake-profile': 'Fake profile', unsafe: 'I feel unsafe', other: 'Something else' };
const words = (interests) => (interests.length ? interests.map((interest) => interest.replace('_', ' ')).join(', ') : 'none set');
const dates = ({ from, to }) => (from ? `${from} to ${to}` : 'no dates given');

async function act(path, options, message) {
  const answer = await api(path, options);
  if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return; }
  render(answer.body);
  say(message, 'alert-success');
}

function mePanel(me) {
  const alias = el('input', { name: 'alias', maxlength: '30', value: me.alias, required: true, autocomplete: 'off' });
  const from = el('input', { name: 'from', type: 'date', value: me.from ?? '' });
  const to = el('input', { name: 'to', type: 'date', value: me.to ?? '' });
  if (me.suspended) return el('section', { class: 'panel' }, el('p', {}, 'An admin has removed this account from travel companions.'));
  return el('form', { class: 'panel', onsubmit: (event) => { event.preventDefault(); act('/companions/me', { method: 'PUT', body: { alias: alias.value, from: from.value, to: to.value } }, 'You are visible to other people who opted in.'); } },
    el('h2', {}, me.optedIn ? 'You are visible' : 'You are not visible'),
    el('p', {}, `Others who opted in see this alias, your dates and your interests: ${words(me.interests)}. Nothing else.`),
    el('div', { class: 'field-row' }, el('label', {}, 'Alias', alias), el('label', {}, 'Travelling from', from), el('label', {}, 'to', to)),
    el('div', { class: 'actions' }, el('button', { class: 'primary-button', type: 'submit' }, me.optedIn ? 'Save changes' : 'Opt in'),
      me.optedIn ? el('button', { class: 'secondary-button', type: 'button', onclick: () => act('/companions/me', { method: 'DELETE' }, 'You opted out. Nobody sees you any more.') }, 'Opt out') : null));
}

function card(person) {
  const reason = el('select', { 'aria-label': `Reason for reporting ${person.alias}` }, Object.entries(REASONS).map(([value, text]) => el('option', { value }, text)));
  return el('article', { class: 'panel' }, el('h2', {}, person.alias),
    person.match ? el('div', {}, el('span', { class: 'match' }, `${person.match.score}%`), ' ', el('span', { class: 'badge' }, person.match.scoredBy === 'model' ? 'AI match score' : 'Counted by code: the AI model did not answer')) : el('span', { class: 'badge' }, 'No score yet'),
    person.match ? el('p', {}, person.match.reason) : null,
    el('p', {}, `Interests: ${words(person.interests)}`),
    el('p', {}, `Travelling: ${dates(person)}${person.sharedDates ? `. You overlap from ${dates(person.sharedDates)}` : ''}`),
    el('div', { class: 'actions' }, el('button', { class: 'secondary-button', type: 'button', onclick: () => act(`/companions/${person.id}/block`, { method: 'POST' }, `You and ${person.alias} no longer see each other.`) }, 'Block')),
    el('details', {}, el('summary', {}, 'Report this person'), el('div', { class: 'actions' }, reason, el('button', { class: 'secondary-button', type: 'button', onclick: () => act(`/companions/${person.id}/report`, { method: 'POST', body: { reason: reason.value } }, `Reported and blocked ${person.alias}. An admin will look at it.`) }, 'Send report'))));
}

function render({ me, companions, blocked }) {
  $('#me').replaceChildren(mePanel(me));
  const holder = $('#companions');
  holder.replaceChildren();
  if (me.optedIn && !me.suspended) {
    const button = el('button', { class: 'primary-button', type: 'button', disabled: !companions.length, onclick: async () => { button.disabled = true; say('The AI is reading the interests. This can take up to 25 seconds.'); await act('/companions/matches', { method: 'POST' }, 'Match scores are ready.'); button.disabled = false; } }, 'Get AI match scores');
    holder.append(el('div', { class: 'section-heading' }, el('h2', {}, 'People who opted in'), button),
      companions.length ? el('div', { class: 'companion-list' }, companions.map(card)) : el('p', {}, 'Nobody else is visible right now.'));
  }
  if (blocked.length) holder.append(el('section', { class: 'panel' }, el('h2', {}, 'People you blocked'), blocked.map((person) => el('p', { class: 'actions' }, person.alias, el('button', { class: 'text-button', type: 'button', onclick: () => act(`/companions/${person.id}/block`, { method: 'DELETE' }, `You unblocked ${person.alias}.`) }, 'Unblock')))));
}

async function showModeration() {
  const answer = await api('/companions/reports');
  if (!answer.ok) return;
  const decide = (id, action) => async () => { const done = await api(`/companions/reports/${id}`, { method: 'PATCH', body: { action } }); if (!done.ok) say(detailOf(done), 'alert-danger'); await showModeration(); };
  $('#moderation').replaceChildren(el('section', { class: 'panel' }, el('h2', {}, 'Reported people (admin)'),
    answer.body.reports.length ? el('table', { class: 'ops-table' }, el('thead', {}, el('tr', {}, ['Alias', 'Reason', 'Status', ''].map((head) => el('th', { scope: 'col' }, head)))), el('tbody', {}, answer.body.reports.map((report) => el('tr', {}, el('td', {}, report.alias), el('td', {}, REASONS[report.reason]), el('td', {}, report.status),
      el('td', { class: 'actions' }, report.status === 'open' ? [el('button', { class: 'text-button', type: 'button', onclick: decide(report.id, 'suspend') }, 'Remove from companions'), el('button', { class: 'text-button', type: 'button', onclick: decide(report.id, 'dismiss') }, 'Dismiss')] : report.status === 'suspended' ? el('button', { class: 'text-button', type: 'button', onclick: decide(report.id, 'dismiss') }, 'Undo the removal') : ''))))) : el('p', {}, 'No report.')));
}

startPage({
  title: 'Sign in to find travel companions',
  onSignedIn: async ({ role }) => {
    say('');
    const answer = await api('/companions');
    if (answer.ok) render(answer.body); else say(detailOf(answer), 'alert-danger');
    if (role === 'admin') await showModeration(); else $('#moderation').replaceChildren();
  }
});
