import { api, detailOf, el, startPage } from '/page-session.mjs';

const $ = (selector) => document.querySelector(selector);
const KINDS = { closed: 'It is closed', 'wrong-price': 'The price is wrong', 'too-far': 'It is too far', 'not-a-good-fit': 'It is not a good fit' };
const status = $('#status');
const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };
const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const asked = new URLSearchParams(location.search);

async function showList(user) {
  const answer = await api('/reports');
  if (!answer.ok) { $('#reports').replaceChildren(el('p', {}, `The list could not be loaded. ${detailOf(answer)}`)); return; }
  const { reports } = answer.body;
  const rows = reports.map((report) => el('tr', {},
    el('td', {}, when.format(new Date(report.reportedAt))),
    el('td', {}, el('a', { href: `/place.html?id=${encodeURIComponent(report.placeId)}` }, report.placeName), ` (stop ${report.stopIndex + 1})`),
    el('td', {}, KINDS[report.kind] ?? report.kind),
    el('td', {}, el('span', { class: `badge ${report.status === 'resolved' ? 'good' : ''}` }, report.status)),
    el('td', {}, el('a', { href: `/ops.html?id=${encodeURIComponent(report.planId)}` }, 'Log of the run')),
    user.role === 'admin' ? el('td', {}, el('button', { class: 'text-button', type: 'button', onclick: async () => {
      const changed = await api(`/reports/${report.id}`, { method: 'PATCH', body: { status: report.status === 'open' ? 'resolved' : 'open' } });
      if (!changed.ok) say(detailOf(changed), 'alert-danger');
      await showList(user);
    } }, report.status === 'open' ? 'Mark as resolved' : 'Open again')) : null));
  $('#reports').replaceChildren(rows.length
    ? el('div', { class: 'scroll' }, el('table', { class: 'ops-table' }, el('thead', {}, el('tr', {}, ['Time (UTC+7)', 'Stop', 'Problem', 'Status', 'Run', ...(user.role === 'admin' ? [''] : [])].map((head) => el('th', { scope: 'col' }, head)))), el('tbody', {}, rows)))
    : el('p', {}, 'No problem has been reported on a schedule you can see.'));
}

async function showForm(user) {
  const holder = $('#report-form');
  const planId = asked.get('plan');
  if (!planId) {
    holder.replaceChildren(el('form', { class: 'ops-filter', onsubmit: (event) => { event.preventDefault(); location.assign(`/report.html?plan=${encodeURIComponent(new FormData(event.target).get('plan').trim())}`); } },
      el('label', {}, 'Plan id', el('input', { name: 'plan', autocomplete: 'off', required: true })), el('button', { class: 'primary-button', type: 'submit' }, 'Choose a stop')));
    return;
  }
  const answer = await api(`/plans/${encodeURIComponent(planId)}`);
  if (!answer.ok) { say(answer.status === 404 ? 'There is no schedule with this id that you can see.' : detailOf(answer), 'alert-danger'); return; }
  const { stops } = answer.body.schedule;
  if (!stops.length) { holder.replaceChildren(); say('This schedule has no stops yet, so there is nothing to report.'); return; }
  // The plan names the places it offered; any other name comes from /places.
  const names = new Map((answer.body.placeOptions ?? []).map((option) => [option.placeId, option.name]));
  await Promise.all(stops.filter((stop) => !names.has(stop.placeId)).map(async ({ placeId }) => { const place = await api(`/places/${encodeURIComponent(placeId)}`); names.set(placeId, place.body?.name ?? placeId); }));
  const chosen = Number(asked.get('stop') ?? 0);
  const stop = el('select', { name: 'stop' }, stops.map((entry, index) => el('option', { value: String(index), selected: index === chosen }, `${index + 1}. ${names.get(entry.placeId)}, ${when.format(new Date(entry.startAt))}`)));
  const kind = el('select', { name: 'kind' }, Object.entries(KINDS).map(([value, text]) => el('option', { value }, text)));
  const send = el('button', { class: 'primary-button', type: 'submit' }, 'Send the report');
  holder.replaceChildren(el('form', { class: 'panel', onsubmit: async (event) => {
    event.preventDefault();
    send.disabled = true;
    const index = Number(stop.value);
    const sent = await api('/reports', { method: 'POST', body: { planId, stopIndex: index, placeId: stops[index].placeId, kind: kind.value } });
    say(sent.ok ? 'Thank you. The report is in the list below, with a link to the log of the run.' : detailOf(sent), sent.ok ? 'alert-success' : 'alert-danger');
    send.disabled = false;
    // Another member edited the plan meanwhile: offer the stops it has now.
    if (sent.body?.type?.endsWith('/stop-changed')) { asked.delete('place'); await showForm(user); }
    await showList(user);
  } }, el('h2', {}, 'What is wrong?'), el('div', { class: 'field-row' }, el('label', {}, 'Stop', stop), el('label', {}, 'Problem', kind), send)));
  // The link was made for another version of the schedule.
  if (asked.get('place') && stops[chosen]?.placeId !== asked.get('place')) say('The schedule has changed since this link was made. Check the stop before you send.');
}

startPage({ title: 'Sign in to report a problem', onSignedIn: async (user) => { say(''); await Promise.all([showForm(user), showList(user)]); } });
