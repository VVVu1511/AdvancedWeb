import { api, detailOf, startPage } from '/page-session.mjs';
import { buildPlanRequest } from '/trip-request-form.mjs';

const form = document.querySelector('#manual-form');
const error = document.querySelector('#form-error');
const status = document.querySelector('#status');
const groupField = document.querySelector('#group-field');
const groupNote = document.querySelector('#group-note');
const budgetField = document.querySelector('#budget-field');
let groups = [];

function showStatus(message, danger = false) {
  status.textContent = message;
  status.className = `alert${danger ? ' alert-danger' : ''}`;
  status.hidden = false;
}

function updateParty() {
  const group = form.elements.party.value === 'group';
  budgetField.hidden = group;
  groupField.hidden = !group || groups.length < 2;
}

async function loadChoices() {
  const [groupAnswer, placeAnswer] = await Promise.all([api('/groups'), api('/places')]);
  groups = groupAnswer.ok ? groupAnswer.body.groups : [];
  form.elements.groupId.replaceChildren(...groups.map((group) => new Option(`Group with ${group.members.length} members`, group.id)));
  if (!groups.length) {
    form.elements.party.value = 'solo';
    groupNote.textContent = 'You are not in a group, so this will be a solo plan.';
  } else groupNote.textContent = 'Every member must have a spending cap before a group plan starts.';
  const places = placeAnswer.ok ? placeAnswer.body.places : [];
  form.elements.startPlaceId.replaceChildren(new Option('No starting place', ''), ...places.map((place) => new Option(place.name, place.id)));
  if (!form.elements.startDate.value) form.elements.startDate.value = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  updateParty();
}

form.addEventListener('change', updateParty);
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fields = new FormData(form);
  const built = buildPlanRequest({
    startDate: fields.get('startDate'), days: fields.get('days'), dayStart: fields.get('dayStart'), dayEnd: fields.get('dayEnd'),
    startPlaceId: fields.get('startPlaceId'), interests: [], party: fields.get('party'),
    groupId: groups.length > 1 ? fields.get('groupId') : '', budgetVnd: fields.get('budgetVnd')
  });
  if (!built.ok) { error.textContent = built.error; error.hidden = false; return; }
  error.hidden = true;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  showStatus('Opening the manual run…');
  const requestRef = String(fields.get('requestRef') ?? '').trim();
  const opened = await api('/runs', { method: 'POST', body: { mode: 'manual', ...(requestRef ? { requestRef } : {}) } });
  if (!opened.ok) { error.textContent = detailOf(opened); error.hidden = false; submit.disabled = false; return; }
  const created = await api('/manual-plans', { method: 'POST', body: { ...built.body, runId: opened.body.runId } });
  if (!created.ok) { error.textContent = detailOf(created); error.hidden = false; submit.disabled = false; return; }
  window.location.assign(`/?plan=${encodeURIComponent(created.body.planId)}`);
});

startPage({ title: 'Sign in to plan manually', onSignedIn: loadChoices });
