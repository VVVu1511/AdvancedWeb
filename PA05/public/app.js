import { fromVietnamInputValue, toVietnamInputValue } from './schedule-form.mjs';
import { logoutSession, SessionRequestScope } from './session-generation.mjs';
import { buildPlanRequest, FORM_INTERESTS } from './trip-request-form.mjs';

const planId = new URLSearchParams(window.location.search).get('plan');
const signIn = document.querySelector('#sign-in');
const signInForm = document.querySelector('#sign-in-form');
const signInError = document.querySelector('#sign-in-error');
const workspace = document.querySelector('#workspace');
const sessionUser = document.querySelector('#session-user');
const logoutButton = document.querySelector('#logout');
const status = document.querySelector('#status');
const warning = document.querySelector('#limit-warning');
const notices = document.querySelector('#notices');
const candidateReview = document.querySelector('#candidate-review');
const scheduleReview = document.querySelector('#schedule-review');
const candidateGrid = document.querySelector('#candidate-grid');
const summary = document.querySelector('#selection-summary');
const confirmButton = document.querySelector('#confirm-candidates');
const candidateTemplate = document.querySelector('#candidate-template');
const scheduleRowTemplate = document.querySelector('#schedule-row-template');
const scheduleRows = document.querySelector('#schedule-rows');
const spending = document.querySelector('#per-person-spending');
const groupSpending = document.querySelector('#group-spending');
const groupSpendingLabel = document.querySelector('#group-spending-label');
const spendingLimits = document.querySelector('#spending-limits');
const addStopButton = document.querySelector('#add-stop');
const updateEstimateButton = document.querySelector('#update-estimate');
const saveButton = document.querySelector('#save-schedule');
const tripRequest = document.querySelector('#trip-request');
const tripForm = document.querySelector('#trip-form');
const tripError = document.querySelector('#trip-error');
const tripInterests = document.querySelector('#trip-interests');
const tripBudget = document.querySelector('#trip-budget-label');
const tripSubmit = document.querySelector('#trip-submit');
const tripStartPlace = document.querySelector('#trip-start-place');
const tripGroupLabel = document.querySelector('#trip-group-label');
const tripGroupNote = document.querySelector('#trip-group-note');
let tripGroups = [];
const decisions = new Map();
let placeOptions = [];
let rowSequence = 0;
let currentVersion = 0;
const sessionRequests = new SessionRequestScope();

function requestFailed(error, generation) {
  return sessionRequests.isCurrent(generation) && error?.name !== 'AbortError';
}

function setStatus(message, kind = '') {
  status.textContent = message;
  status.className = `alert ${kind}`.trim();
  status.hidden = false;
}

// What the agent says about this plan (docs/pa5-contracts.md, E7).
function renderNotices(texts = []) {
  notices.replaceChildren(...texts.map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  notices.hidden = !texts.length;
}

function showSignIn(message = '') {
  workspace.hidden = true;
  signIn.hidden = false;
  logoutButton.hidden = true;
  sessionUser.hidden = true;
  document.querySelector('#step-label').hidden = true;
  signInError.textContent = message;
  signInError.hidden = !message;
}

function showWorkspace(userId) {
  signIn.hidden = true;
  workspace.hidden = false;
  logoutButton.hidden = false;
  sessionUser.textContent = userId;
  sessionUser.hidden = false;
  document.querySelector('#step-label').hidden = false;
}

function updateSummary() {
  const values = [...decisions.values()];
  const pinned = values.filter((value) => value === 'pinned').length;
  const removed = values.filter((value) => value === 'removed').length;
  summary.textContent = `${pinned} pinned, ${removed} removed, ${values.length - removed} retained`;
}

function setDecision(placeId, next, card) {
  const current = decisions.get(placeId);
  decisions.set(placeId, current === next ? 'kept' : next);
  const decision = decisions.get(placeId);
  card.dataset.decision = decision;
  card.querySelector('.pin-button').setAttribute('aria-pressed', String(decision === 'pinned'));
  card.querySelector('.remove-button').setAttribute('aria-pressed', String(decision === 'removed'));
  updateSummary();
}

function renderCandidates(candidates) {
  decisions.clear();
  candidateGrid.replaceChildren();
  for (const candidate of candidates) {
    decisions.set(candidate.placeId, 'kept');
    const card = candidateTemplate.content.firstElementChild.cloneNode(true);
    card.dataset.placeId = candidate.placeId;
    card.dataset.decision = 'kept';
    card.querySelector('.time-chip').textContent = candidate.timeOfDay ?? 'Flexible';
    card.querySelector('.score').textContent = `${candidate.score.toFixed(1)} / 10`;
    card.querySelector('h3').textContent = candidate.name;
    card.querySelector('.reasoning').textContent = candidate.reasoning;
    card.querySelector('.pin-button').addEventListener('click', () => setDecision(candidate.placeId, 'pinned', card));
    card.querySelector('.remove-button').addEventListener('click', () => setDecision(candidate.placeId, 'removed', card));
    candidateGrid.append(card);
  }
  updateSummary();
}

function renderMenuOptions(row, selectedItemIds = []) {
  const placeId = row.querySelector('.place-id').value;
  const menu = placeOptions.find((option) => option.placeId === placeId)?.menu ?? [];
  const list = row.querySelector('.item-options-list');
  list.replaceChildren();
  for (const item of menu) {
    const label = document.createElement('label');
    label.className = 'item-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = `items-${row.dataset.rowId}`;
    checkbox.value = item.itemId;
    checkbox.checked = selectedItemIds.includes(item.itemId);
    const text = document.createElement('span');
    text.textContent = `${item.name} · ${formatVnd(item.priceVnd)}`;
    label.append(checkbox, text);
    list.append(label);
  }
}

function addScheduleRow(stop = {}) {
  const row = scheduleRowTemplate.content.firstElementChild.cloneNode(true);
  row.dataset.rowId = String(rowSequence += 1);
  const placeSelect = row.querySelector('.place-id');
  for (const option of placeOptions) {
    const element = document.createElement('option');
    element.value = option.placeId;
    element.textContent = option.name;
    placeSelect.append(element);
  }
  if (stop.placeId && !placeOptions.some((option) => option.placeId === stop.placeId)) {
    const unavailable = document.createElement('option');
    unavailable.value = stop.placeId;
    unavailable.textContent = stop.placeId;
    placeSelect.append(unavailable);
  }
  placeSelect.value = stop.placeId ?? placeOptions[0]?.placeId ?? '';
  const updateReportLink = () => {
    const index = [...scheduleRows.children].indexOf(row);
    row.querySelector('.report-stop').href = `/report.html?plan=${encodeURIComponent(planId)}&stop=${Math.max(0, index)}&place=${encodeURIComponent(placeSelect.value)}`;
  };
  placeSelect.addEventListener('change', () => { renderMenuOptions(row); updateReportLink(); });
  renderMenuOptions(row, stop.itemIds ?? []);
  row.querySelector('.start-at').value = toVietnamInputValue(stop.startAt);
  row.querySelector('.end-at').value = toVietnamInputValue(stop.endAt);
  row.querySelector('.remove-stop').addEventListener('click', () => {
    if (scheduleRows.children.length > 1) { row.remove(); refreshRowLinks(); }
  });
  row.querySelector('.move-up').addEventListener('click', () => { if (row.previousElementSibling) scheduleRows.insertBefore(row, row.previousElementSibling); refreshRowLinks(); });
  row.querySelector('.move-down').addEventListener('click', () => { if (row.nextElementSibling) scheduleRows.insertBefore(row.nextElementSibling, row); refreshRowLinks(); });
  row.draggable = true;
  row.addEventListener('dragstart', () => row.classList.add('dragging'));
  row.addEventListener('dragend', () => { row.classList.remove('dragging'); refreshRowLinks(); });
  row.addEventListener('dragover', (event) => {
    event.preventDefault();
    const dragging = scheduleRows.querySelector('.dragging');
    if (dragging && dragging !== row) scheduleRows.insertBefore(dragging, event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2 ? row : row.nextElementSibling);
  });
  scheduleRows.append(row);
  updateReportLink();
}

function refreshRowLinks() {
  [...scheduleRows.children].forEach((row, index) => {
    const place = row.querySelector('.place-id').value;
    row.querySelector('.report-stop').href = `/report.html?plan=${encodeURIComponent(planId)}&stop=${index}&place=${encodeURIComponent(place)}`;
  });
}

function readSchedule() {
  return {
    stops: [...scheduleRows.querySelectorAll('tr')].map((row) => ({
      placeId: row.querySelector('.place-id').value.trim(),
      itemIds: [...row.querySelectorAll('.item-options input:checked')].map((input) => input.value),
      startAt: fromVietnamInputValue(row.querySelector('.start-at').value),
      endAt: fromVietnamInputValue(row.querySelector('.end-at').value)
    }))
  };
}

function formatVnd(value) {
  return Number.isInteger(value) ? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value) : 'Check place and item IDs';
}

function renderSpending(summary) {
  spending.textContent = formatVnd(summary?.perPersonVnd);
  groupSpending.textContent = formatVnd(summary?.groupTotalVnd);
  groupSpendingLabel.textContent = summary?.partySize === 1 ? 'Trip total' : 'Group total';
  spendingLimits.textContent = summary
    ? `Per-person limit ${formatVnd(summary.perPersonLimitVnd)} · Total limit ${formatVnd(summary.groupTotalLimitVnd)}`
    : 'Limits are not available.';
}

function renderSchedule(body) {
  candidateReview.hidden = true;
  scheduleReview.hidden = false;
  document.querySelector('#page-title').textContent = body.phase === 'shared'
    ? 'Your group plan is saved'
    : 'Review the plan before sharing';
  document.querySelector('.lede').textContent = body.phase === 'shared'
    ? 'Everyone in the group can now view the same validated schedule.'
    : 'Adjust the stops and times, check the per-person estimate, then Save when the plan is ready for the group.';
  document.querySelector('#step-label').textContent = body.phase === 'shared' ? 'Shared plan' : 'Step 2 of 2';
  placeOptions = body.placeOptions ?? [];
  currentVersion = body.version ?? 0;
  scheduleRows.replaceChildren();
  for (const stop of body.schedule.stops) addScheduleRow(stop);
  renderSpending(body.spending);
  renderNotices(body.notices);
  if (body.warning) {
    warning.textContent = body.warning;
    warning.hidden = false;
    saveButton.disabled = true;
    document.querySelector('#sharing-note').textContent = 'This limit-warning draft cannot be shared. Start a new agent run.';
  }
  if (body.phase === 'shared') {
    scheduleReview.dataset.shared = 'true';
    addStopButton.hidden = false;
    updateEstimateButton.hidden = false;
    updateEstimateButton.textContent = 'Save shared changes';
    saveButton.hidden = true;
    document.querySelector('#sharing-note').textContent = `Shared version ${currentVersion}. If another member saves first, you will review their version before retrying.`;
  } else {
    delete scheduleReview.dataset.shared;
    addStopButton.hidden = false;
    updateEstimateButton.hidden = false;
    updateEstimateButton.textContent = 'Update estimate';
    saveButton.hidden = false;
  }
}

function showTripRequest() {
  if (!tripInterests.childElementCount) {
    for (const interest of FORM_INTERESTS) {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.name = 'interests';
      box.value = interest;
      label.append(box, ` ${interest.replace('_', ' ')}`);
      tripInterests.append(label);
    }
  }
  const startDate = tripForm.elements.startDate;
  if (!startDate.value) startDate.value = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  candidateReview.hidden = true;
  scheduleReview.hidden = true;
  tripRequest.hidden = false;
  document.querySelector('#page-title').textContent = 'Plan a trip with the agent';
  setStatus('Describe the trip. The agent proposes 8 to 12 places for you to pin or remove.');
  loadTripGroups(sessionRequests.generation);
}

// The group choice for a group trip (GET /groups). With no group the form
// points to the group page; with several the member picks one (C11's 409).
async function loadTripGroups(generation) {
  try {
    const response = await sessionRequests.fetch('/groups', {}, generation);
    if (!response.ok || !sessionRequests.isCurrent(generation)) return;
    tripGroups = (await response.json()).groups;
  } catch {
    return;
  }
  if (!sessionRequests.isCurrent(generation)) return;
  const select = tripForm.elements.groupId;
  select.replaceChildren(...tripGroups.map((group) => new Option(
    `${group.isOwner ? 'My group' : `${group.ownerId}'s group`}, ${group.members.length} ${group.members.length === 1 ? 'member' : 'members'}, total ${group.totalCapVnd.toLocaleString('vi-VN')} ₫${group.members.some((member) => !Number.isInteger(member.spendingCapVnd)) ? ', waiting for caps' : ''}`,
    group.id
  )));
  if (!tripGroups.length) {
    tripForm.elements.party.value = 'solo';
    tripGroupNote.textContent = 'You are not in a group yet. Plan a trip just for you, or create or join a group on My groups.';
  }
  updateTripParty();
}

async function loadStartingPlaces(generation) {
  try {
    const response = await sessionRequests.fetch('/places', {}, generation);
    if (!response.ok || !sessionRequests.isCurrent(generation)) return;
    const body = await response.json();
    tripStartPlace.replaceChildren(new Option('No starting place', ''), ...body.places.map((place) => new Option(place.name, place.id)));
  } catch { /* the field remains optional */ }
}

function updateTripParty() {
  const group = tripForm.elements.party.value === 'group';
  tripBudget.hidden = group;
  tripGroupLabel.hidden = !group || tripGroups.length < 2;
  tripGroupNote.hidden = !tripGroupNote.textContent || (group && tripGroups.length > 0);
}

tripForm.addEventListener('change', updateTripParty);

tripForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(tripForm);
  const built = buildPlanRequest({
    startDate: form.get('startDate'),
    days: form.get('days'),
    dayStart: form.get('dayStart'),
    dayEnd: form.get('dayEnd'),
    startPlaceId: form.get('startPlaceId'),
    interests: form.getAll('interests'),
    party: form.get('party'),
    groupId: tripGroups.length > 1 ? form.get('groupId') : '',
    budgetVnd: form.get('budgetVnd')
  });
  if (!built.ok) {
    tripError.textContent = built.error;
    tripError.hidden = false;
    return;
  }
  tripError.hidden = true;
  tripSubmit.disabled = true;
  const generation = sessionRequests.generation;
  setStatus('The agent is choosing places. This can take up to 90 seconds.');
  try {
    const opened = await sessionRequests.fetch('/runs', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'agent' })
    }, generation);
    const run = await opened.json();
    if (!opened.ok) throw new Error(run.detail ?? 'The run could not be opened.');
    const response = await sessionRequests.fetch('/plans', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...built.body, runId: run.runId })
    }, generation);
    const body = await response.json();
    if (!sessionRequests.isCurrent(generation)) return;
    if (!response.ok) {
      setStatus('The agent did not return places.', 'alert-danger');
      tripError.textContent = body.detail ?? 'The plan request failed. Try again.';
      tripError.hidden = false;
      return;
    }
    window.location.assign(`/?plan=${encodeURIComponent(body.planId)}`);
  } catch (error) {
    if (requestFailed(error, generation)) setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    tripSubmit.disabled = false;
  }
});

async function loadCandidates(generation) {
  if (!planId) {
    setStatus('Open this page with a plan query parameter, for example ?plan=your-plan-id.', 'alert-danger');
    return;
  }
  const response = await sessionRequests.fetch(`/plans/${encodeURIComponent(planId)}/candidates`, {}, generation);
  const body = await response.json();
  if (!sessionRequests.isCurrent(generation)) return;
  if (!response.ok) {
    setStatus(body.detail ?? 'The candidate draft could not be loaded.', 'alert-danger');
    return;
  }
  if (body.warning) {
    warning.textContent = body.warning;
    warning.hidden = false;
  }
  renderNotices(body.notices);
  renderCandidates(body.candidates);
  status.hidden = true;
  candidateReview.hidden = false;
}

confirmButton.addEventListener('click', async () => {
  const generation = sessionRequests.generation;
  confirmButton.disabled = true;
  setStatus('Building a schedule from your confirmed places...');
  const pinnedPlaceIds = [];
  const removedPlaceIds = [];
  for (const [placeId, decision] of decisions) {
    if (decision === 'pinned') pinnedPlaceIds.push(placeId);
    if (decision === 'removed') removedPlaceIds.push(placeId);
  }
  try {
    const response = await sessionRequests.fetch(`/plans/${encodeURIComponent(planId)}/candidates/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pinnedPlaceIds, removedPlaceIds })
    }, generation);
    const body = await response.json();
    if (!sessionRequests.isCurrent(generation)) return;
    if (!response.ok) {
      setStatus(body.detail ?? 'The shortlist could not be confirmed.', 'alert-danger');
      return;
    }
    candidateReview.hidden = true;
    renderSchedule(body);
    setStatus('Shortlist confirmed.', 'alert-success');
  } catch (error) {
    if (requestFailed(error, generation)) setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    if (sessionRequests.isCurrent(generation)) confirmButton.disabled = false;
  }
});

addStopButton.addEventListener('click', () => addScheduleRow());

updateEstimateButton.addEventListener('click', async () => {
  const generation = sessionRequests.generation;
  updateEstimateButton.disabled = true;
  try {
    const schedule = readSchedule();
    const response = await sessionRequests.fetch(`/plans/${encodeURIComponent(planId)}/schedule`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(scheduleReview.dataset.shared ? { baseVersion: currentVersion, schedule } : schedule)
    }, generation);
    const body = await response.json();
    if (!sessionRequests.isCurrent(generation)) return;
    if (!response.ok) {
      if (response.status === 409 && body.current) {
        renderSchedule(body.current);
        setStatus('Another member saved first. Their latest version is now shown; review it before retrying.', 'alert-danger');
        return;
      }
      setStatus(body.detail ?? 'The estimate could not be updated.', 'alert-danger');
      return;
    }
    renderSchedule(body);
    setStatus(body.phase === 'shared' ? `Shared version ${body.version} saved.` : 'Draft and spending estimate updated.', 'alert-success');
  } catch (error) {
    if (requestFailed(error, generation)) setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    if (sessionRequests.isCurrent(generation)) updateEstimateButton.disabled = false;
  }
});

saveButton.addEventListener('click', async () => {
  const generation = sessionRequests.generation;
  saveButton.disabled = true;
  setStatus('Validating the exact schedule before sharing...');
  try {
    const response = await sessionRequests.fetch(`/plans/${encodeURIComponent(planId)}/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(readSchedule())
    }, generation);
    const body = await response.json();
    if (!sessionRequests.isCurrent(generation)) return;
    if (!response.ok) {
      setStatus(body.rule ? `${body.detail} Rule: ${body.rule}.` : body.detail ?? 'Save failed.', 'alert-danger');
      return;
    }
    renderSchedule(body);
    setStatus('Saved once and shared with your group.', 'alert-success');
  } catch (error) {
    if (requestFailed(error, generation)) setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    if (sessionRequests.isCurrent(generation) && !scheduleReview.dataset.shared) saveButton.disabled = false;
  }
});

async function initialize(generation) {
  if (!planId) {
    showTripRequest();
    await loadStartingPlaces(generation);
    return;
  }
  const response = await sessionRequests.fetch(`/plans/${encodeURIComponent(planId)}`, {}, generation);
  if (!sessionRequests.isCurrent(generation)) return;
  if (response.ok) {
    const body = await response.json();
    if (!sessionRequests.isCurrent(generation)) return;
    renderSchedule(body);
    status.hidden = true;
    return;
  }
  await loadCandidates(generation);
}

signInForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = signInForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  signInError.hidden = true;
  let generation = null;
  try {
    const form = new FormData(signInForm);
    const response = await fetch('/session/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: form.get('email'), password: form.get('password') })
    });
    const body = await response.json();
    if (!response.ok) {
      showSignIn(body.detail ?? 'The email or password is incorrect.');
      return;
    }
    signInForm.reset();
    generation = sessionRequests.renew();
    showWorkspace(body.userId);
    await initialize(generation);
  } catch (error) {
    if (generation === null) showSignIn('The server could not be reached. Try again.');
    else if (requestFailed(error, generation)) setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    submit.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  const loggedOut = await logoutSession();
  logoutButton.disabled = false;
  if (!loggedOut) {
    setStatus('Sign out could not be confirmed. Try again.', 'alert-danger');
    return;
  }
  sessionRequests.renew();
  candidateReview.hidden = true;
  scheduleReview.hidden = true;
  tripRequest.hidden = true;
  showSignIn();
});

async function boot() {
  let generation = null;
  try {
    const response = await fetch('/session');
    if (!response.ok) {
      showSignIn();
      return;
    }
    const body = await response.json();
    generation = sessionRequests.renew();
    showWorkspace(body.userId);
    await initialize(generation);
  } catch (error) {
    if (generation === null) showSignIn('The server could not be reached. Try again.');
    else if (requestFailed(error, generation)) setStatus('The server could not be reached. Try again.', 'alert-danger');
  }
}

boot();
