const planId = new URLSearchParams(window.location.search).get('plan');
const status = document.querySelector('#status');
const warning = document.querySelector('#limit-warning');
const candidateReview = document.querySelector('#candidate-review');
const scheduleReview = document.querySelector('#schedule-review');
const candidateGrid = document.querySelector('#candidate-grid');
const summary = document.querySelector('#selection-summary');
const confirmButton = document.querySelector('#confirm-candidates');
const candidateTemplate = document.querySelector('#candidate-template');
const scheduleRowTemplate = document.querySelector('#schedule-row-template');
const scheduleRows = document.querySelector('#schedule-rows');
const spending = document.querySelector('#per-person-spending');
const addStopButton = document.querySelector('#add-stop');
const updateEstimateButton = document.querySelector('#update-estimate');
const saveButton = document.querySelector('#save-schedule');
const decisions = new Map();

function setStatus(message, kind = '') {
  status.textContent = message;
  status.className = `alert ${kind}`.trim();
  status.hidden = false;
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

function toLocalInputValue(value) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return '';
  const local = new Date(date.valueOf() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 19);
}

function fromLocalInputValue(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toISOString();
}

function addScheduleRow(stop = {}) {
  const row = scheduleRowTemplate.content.firstElementChild.cloneNode(true);
  row.querySelector('.place-id').value = stop.placeId ?? '';
  row.querySelector('.item-id').value = stop.itemId ?? '';
  row.querySelector('.start-at').value = toLocalInputValue(stop.startAt);
  row.querySelector('.end-at').value = toLocalInputValue(stop.endAt);
  row.querySelector('.remove-stop').addEventListener('click', () => {
    if (scheduleRows.children.length > 1) row.remove();
  });
  scheduleRows.append(row);
}

function readSchedule() {
  return {
    stops: [...scheduleRows.querySelectorAll('tr')].map((row) => ({
      placeId: row.querySelector('.place-id').value.trim(),
      itemId: row.querySelector('.item-id').value.trim(),
      startAt: fromLocalInputValue(row.querySelector('.start-at').value),
      endAt: fromLocalInputValue(row.querySelector('.end-at').value)
    }))
  };
}

function formatVnd(value) {
  return Number.isInteger(value) ? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value) : 'Check place and item IDs';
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
  scheduleRows.replaceChildren();
  for (const stop of body.schedule.stops) addScheduleRow(stop);
  spending.textContent = formatVnd(body.perPersonSpendingVnd);
  if (body.warning) {
    warning.textContent = body.warning;
    warning.hidden = false;
    saveButton.disabled = true;
    document.querySelector('#sharing-note').textContent = 'This limit-warning draft cannot be shared. Start a new agent run.';
  }
  if (body.phase === 'shared') {
    scheduleReview.dataset.shared = 'true';
    scheduleRows.querySelectorAll('input, button').forEach((control) => { control.disabled = true; });
    addStopButton.hidden = true;
    updateEstimateButton.hidden = true;
    saveButton.hidden = true;
    document.querySelector('#sharing-note').textContent = 'Saved once and shared with the group.';
  }
}

async function loadCandidates() {
  if (!planId) {
    setStatus('Open this page with a plan query parameter, for example ?plan=your-plan-id.', 'alert-danger');
    return;
  }
  const response = await fetch(`/plans/${encodeURIComponent(planId)}/candidates`);
  const body = await response.json();
  if (!response.ok) {
    setStatus(body.detail ?? 'The candidate draft could not be loaded.', 'alert-danger');
    return;
  }
  if (body.warning) {
    warning.textContent = body.warning;
    warning.hidden = false;
  }
  renderCandidates(body.candidates);
  status.hidden = true;
  candidateReview.hidden = false;
}

confirmButton.addEventListener('click', async () => {
  confirmButton.disabled = true;
  setStatus('Building a schedule from your confirmed places...');
  const pinnedPlaceIds = [];
  const removedPlaceIds = [];
  for (const [placeId, decision] of decisions) {
    if (decision === 'pinned') pinnedPlaceIds.push(placeId);
    if (decision === 'removed') removedPlaceIds.push(placeId);
  }
  try {
    const response = await fetch(`/plans/${encodeURIComponent(planId)}/candidates/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pinnedPlaceIds, removedPlaceIds })
    });
    const body = await response.json();
    if (!response.ok) {
      setStatus(body.detail ?? 'The shortlist could not be confirmed.', 'alert-danger');
      return;
    }
    candidateReview.hidden = true;
    renderSchedule(body);
    setStatus('Shortlist confirmed.', 'alert-success');
  } catch {
    setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    confirmButton.disabled = false;
  }
});

addStopButton.addEventListener('click', () => addScheduleRow());

updateEstimateButton.addEventListener('click', async () => {
  updateEstimateButton.disabled = true;
  try {
    const response = await fetch(`/plans/${encodeURIComponent(planId)}/schedule`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(readSchedule())
    });
    const body = await response.json();
    if (!response.ok) {
      setStatus(body.detail ?? 'The estimate could not be updated.', 'alert-danger');
      return;
    }
    spending.textContent = formatVnd(body.perPersonSpendingVnd);
    setStatus('Draft and spending estimate updated.', 'alert-success');
  } catch {
    setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    updateEstimateButton.disabled = false;
  }
});

saveButton.addEventListener('click', async () => {
  saveButton.disabled = true;
  setStatus('Validating the exact schedule before sharing...');
  try {
    const response = await fetch(`/plans/${encodeURIComponent(planId)}/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(readSchedule())
    });
    const body = await response.json();
    if (!response.ok) {
      setStatus(body.rule ? `${body.detail} Rule: ${body.rule}.` : body.detail ?? 'Save failed.', 'alert-danger');
      return;
    }
    renderSchedule(body);
    setStatus('Saved once and shared with your group.', 'alert-success');
  } catch {
    setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    if (!scheduleReview.dataset.shared) saveButton.disabled = false;
  }
});

async function initialize() {
  if (!planId) {
    await loadCandidates();
    return;
  }
  const response = await fetch(`/plans/${encodeURIComponent(planId)}`);
  if (response.ok) {
    const body = await response.json();
    renderSchedule(body);
    status.hidden = true;
    return;
  }
  await loadCandidates();
}

initialize().catch(() => setStatus('The server could not be reached. Try again.', 'alert-danger'));
