const planId = new URLSearchParams(window.location.search).get('plan');
const status = document.querySelector('#status');
const warning = document.querySelector('#limit-warning');
const candidateReview = document.querySelector('#candidate-review');
const scheduleReview = document.querySelector('#schedule-review');
const candidateGrid = document.querySelector('#candidate-grid');
const summary = document.querySelector('#selection-summary');
const confirmButton = document.querySelector('#confirm-candidates');
const candidateTemplate = document.querySelector('#candidate-template');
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
    scheduleReview.hidden = false;
    document.querySelector('#step-label').textContent = 'Step 2 of 2';
    document.querySelector('#schedule-content').textContent = 'Schedule ready for review.';
    setStatus('Shortlist confirmed.', 'alert-success');
  } catch {
    setStatus('The server could not be reached. Try again.', 'alert-danger');
  } finally {
    confirmButton.disabled = false;
  }
});

loadCandidates().catch(() => setStatus('The server could not be reached. Try again.', 'alert-danger'));
