import { api, detailOf, el, startPage } from '/page-session.mjs';

const $ = (selector) => document.querySelector(selector);
const status = $('#status');
const say = (message, kind = '') => { status.textContent = message; status.className = `alert ${kind}`.trim(); status.hidden = !message; };

const inVietnam = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', ...options });
const dateTime = inVietnam({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const hourOnly = inVietnam({ hour: '2-digit', minute: '2-digit' });
const dayHour = inVietnam({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const at = (iso) => dateTime.format(new Date(iso));
const seconds = (ms) => (ms === null || ms === undefined ? 'No data' : `${(ms / 1_000).toFixed(1)} s`);
const duration = (ms) => (ms === null || ms === undefined ? '' : ms >= 1_000 ? `${(ms / 1_000).toFixed(2)} s` : `${ms < 10 ? ms.toFixed(2) : Math.round(ms)} ms`);
const percent = (share) => (share === null ? 'No data' : `${(share * 100).toFixed(1).replace(/\.0$/, '')}%`);
const count = (number, one) => `${number} ${one}${number === 1 ? '' : 's'}`;
const usd = (value) => `$${value < 0.1 ? value.toFixed(5) : value.toFixed(2)}`;
const badge = (text, kind = '') => el('span', { class: `badge ${kind}` }, text);
const table = (heads, rows, empty) => (rows.length
  ? el('div', { class: 'scroll', tabindex: '0' }, el('table', { class: 'ops-table' }, el('thead', {}, el('tr', {}, heads.map((head) => el('th', { scope: 'col' }, head)))), el('tbody', {}, rows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, cell)))))))
  : el('p', {}, empty));
const runLink = (id) => el('a', { class: 'mono', href: `/ops.html?id=${encodeURIComponent(id)}` }, id);

// One run -------------------------------------------------------------------

function describe(step) {
  const d = step.details ?? {};
  const parts = [];
  if (step.structure) parts.push(`structure ${step.structure}`);
  if (d.args) parts.push(JSON.stringify(d.args));
  if (d.usage) parts.push(`${d.usage.inputTokens} input and ${d.usage.outputTokens} output tokens`);
  if (typeof d.costUsd === 'number') parts.push(`${usd(d.costUsd)} at list price`);
  if (d.rules) parts.push(d.rules.length ? `rules: ${d.rules.join(', ')}` : 'no rule broken');
  if (d.error) parts.push(typeof d.error === 'string' ? d.error : d.error.detail);
  if (d.scoredBy) parts.push(`scored by ${d.scoredBy}`);
  if (d.outcome) parts.push(`${d.outcome}${d.code ? ` (${d.code})` : ''}, ${d.toolCalls ?? 0} tool calls, ${d.repairRounds ?? 0} repair rounds${d.limitHit ? `, limit: ${d.limitHit}` : ''}`);
  for (const [key, value] of Object.entries(d)) if (!['args', 'usage', 'costUsd', 'rules', 'error', 'scoredBy', 'outcome', 'code', 'toolCalls', 'repairRounds', 'limitHit', 'model', 'seq', 'errorKind'].includes(key)) parts.push(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`);
  return parts.join(' · ');
}

// Each phase has its own time scale: a person may wait an hour between them.
function spanRow(step, from, total, child) {
  const bar = el('i', { class: `${step.kind} ${step.ok === false ? 'bad' : ''}` });
  bar.style.left = `${Math.min(98, Math.max(0, ((step.startMs - from) / total) * 100))}%`;
  bar.style.width = `${Math.min(100, ((step.durationMs ?? 0) / total) * 100)}%`;
  return el('div', { class: `span ${step.kind} ${child ? 'child' : ''}` },
    el('div', { class: 'span-name' }, step.name, step.ok === false ? [' ', badge('failed', 'bad')] : null, el('small', {}, `${child ? '' : `${at(new Date(step.startMs).toISOString())} `}${describe(step)}`)),
    el('div', { class: 'span-track', 'aria-hidden': 'true' }, step.durationMs === null ? null : bar),
    el('div', { class: 'span-time' }, duration(step.durationMs)));
}

async function showRun(id) {
  const answer = await api(`/ops/runs/${encodeURIComponent(id)}`);
  const holder = $('#run');
  holder.hidden = !answer.ok;
  if (!answer.ok) { say(detailOf(answer), 'alert-danger'); return; }
  say('');
  const { events, trace } = answer.body;
  const rows = trace.spans.flatMap((span) => {
    const total = Math.max(1, span.durationMs ?? 0);
    return [spanRow(span, span.startMs, total, false), ...span.steps.map((step) => spanRow(step, span.startMs, total, true))];
  });
  const swatch = (kind, text) => el('span', {}, el('i', { class: kind }), text);
  holder.replaceChildren(
    el('section', { class: 'panel' }, el('h2', {}, 'Trace'), el('p', { class: 'mono' }, id),
      el('p', { class: 'key' }, swatch('phase', 'Phase'), swatch('tool', 'Tool call, repair or validator'), swatch('model', 'Model call'), swatch('bad', 'Failed')),
      el('div', { class: 'trace' }, rows)),
    el('section', { class: 'panel' }, el('h2', {}, `Log lines (${events.length})`),
      table(['Time (UTC+7)', 'Level', 'Service', 'Event', 'Fields'], events.map(({ time, level, service, event, id: _, ...fields }) => [at(time), badge(level, level === 'error' ? 'bad' : ''), service, event, el('span', { class: 'mono' }, JSON.stringify(fields))]), 'No line.')));
}

// The dashboard -------------------------------------------------------------

const svg = (tag, attributes) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value); return node; };

function plansChart(hours) {
  // Drawn at the size it is shown, so the text is not stretched.
  const width = Math.max(300, document.querySelector('main').clientWidth - 42);
  const height = 200;
  const [left, bottom, top] = [34, 24, 12];
  const most = Math.max(1, ...hours.map((entry) => entry.plans));
  const step = Math.max(1, Math.ceil(most / 4));
  const scale = Math.ceil(most / step) * step;
  const y = (value) => height - bottom - (value / scale) * (height - bottom - top);
  const slot = (width - left) / hours.length;
  const thick = Math.min(24, Math.max(2, slot - 2));
  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Plans returned in each hour' });
  const labels = [];
  for (let value = 0; value <= scale; value += step) chart.append(svg('line', { class: 'grid', x1: left, x2: width, y1: y(value), y2: y(value) }), Object.assign(svg('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' }), { textContent: value }));
  const tip = el('div', { class: 'tooltip', hidden: true });
  const every = Math.ceil(hours.length / Math.max(3, Math.min(8, Math.floor(width / 110))));
  hours.forEach((entry, index) => {
    const x = left + index * slot;
    const label = (hours.length > 24 ? dayHour : hourOnly).format(new Date(entry.hour));
    const hit = svg('rect', { class: 'hit', x, y: 0, width: slot, height: height - bottom, tabindex: entry.plans ? 0 : -1 });
    const show = () => { tip.replaceChildren(el('strong', {}, `${entry.plans} plan${entry.plans === 1 ? '' : 's'}`), label); tip.hidden = false; tip.style.left = `${Math.min(86, (x / width) * 100)}%`; };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('focus', show);
    for (const name of ['pointerleave', 'blur']) hit.addEventListener(name, () => { tip.hidden = true; });
    chart.append(hit);
    const h = height - bottom - y(entry.plans);
    const r = Math.min(4, h, thick / 2);
    const x0 = x + (slot - thick) / 2;
    if (entry.plans) chart.append(svg('path', { class: 'bar', d: `M${x0},${height - bottom}v${-(h - r)}q0,${-r} ${r},${-r}h${thick - 2 * r}q${r},0 ${r},${r}v${h - r}z` }));
    if (index % every === 0) labels.push(Object.assign(svg('text', { x: x + slot / 2, y: height - 6, 'text-anchor': index === 0 ? 'start' : 'middle' }), { textContent: label }));
  });
  chart.append(...labels);
  return el('div', { class: 'chart' }, chart, tip);
}

const tile = (label, value, note) => el('div', { class: 'tile' }, el('dt', {}, label), el('dd', {}, value, note ? el('small', {}, note) : null));
const ruleRows = (byRule) => Object.entries(byRule).sort((first, second) => second[1] - first[1]).map(([rule, count]) => [rule, String(count)]);

function sloPanel(slo) {
  const state = slo.met === null ? badge(`Not judged: fewer than ${slo.minRuns} requests`) : slo.met ? badge('Met', 'good') : badge('Missed', 'bad');
  return el('section', { class: 'panel' }, el('h2', {}, 'Service level objective'),
    el('p', {}, `At least ${percent(slo.target)} of plan requests return a plan scored by the model within ${count(slo.withinMs / 1_000, 'second')}, over the last ${slo.windowHours} hours. A failed request is a miss, and so is a plan that code scored because the model did not answer.${slo.withinMs === 60_000 ? '' : ' This is a rehearsal limit; the objective is 60 seconds.'}`),
    el('p', {}, el('strong', {}, `${percent(slo.share)} `), `(${slo.good} of ${slo.runs}) `, state, ' ', slo.firing ? badge('Alert is firing', 'bad') : badge('Alert is quiet')));
}

function spendPanel(spend) {
  const { month, capUsd } = spend;
  const share = month.usd / capUsd;
  const fill = el('i');
  fill.style.width = `${Math.min(100, share * 100)}%`;
  return el('section', { class: 'panel' }, el('h2', {}, 'Model spend this month'),
    el('p', {}, el('strong', {}, usd(month.usd)), ` of the ${usd(capUsd)} cap, at list price (${percent(share)}).`),
    el('div', { class: `meter ${share >= 1 ? 'bad' : ''}`, 'aria-hidden': 'true' }, fill),
    el('p', {}, `${month.calls} answered calls, ${month.inputTokens.toLocaleString('en')} input and ${month.outputTokens.toLocaleString('en')} output tokens.${month.unpriced ? ` ${month.unpriced} calls have no known price and are not in the sum.` : ''}${spend.freeTier ? ' The key is on the free tier, so the amount billed is $0.' : ''}`));
}

async function showDashboard(hours = 24) {
  const [metrics, runs] = await Promise.all([api(`/ops/metrics?hours=${hours}`), api('/ops/runs')]);
  if (!metrics.ok) { say(metrics.status === 403 ? 'The dashboard needs an admin account. You can still open a run of yours by its id.' : detailOf(metrics), metrics.status === 403 ? '' : 'alert-danger'); return; }
  const m = metrics.body;
  const choose = el('select', { onchange: (event) => showDashboard(Number(event.target.value)) }, [[24, 'Last 24 hours'], [168, 'Last 7 days']].map(([value, text]) => el('option', { value: String(value), selected: value === hours }, text)));
  const dashboard = $('#dashboard');
  dashboard.replaceChildren(
    el('div', { class: 'ops-filter' }, el('label', {}, 'Time range', choose), el('button', { class: 'secondary-button', type: 'button', onclick: () => showDashboard(hours) }, 'Refresh')),
    el('div', { class: 'two' }, sloPanel(m.slo), spendPanel(m.spend)),
    el('dl', { class: 'tiles' },
      tile('Plans per hour', (m.requests.returned / m.hours).toFixed(2), `${m.requests.returned} returned, ${m.requests.failed} failed, ${m.requests.refused} refused`),
      tile('Plan time, p50', seconds(m.planTimeMs.p50), `Agent time of ${m.planTimeMs.plans} returned plans`),
      tile('Plan time, p90', seconds(m.planTimeMs.p90)),
      tile('Tool calls with the correct structure', percent(m.toolCalls.share), `${m.toolCalls.correct} of ${m.toolCalls.total}`),
      tile('Repair rounds', String(m.repairRounds.total), m.repairRounds.perPlan === null ? null : `${m.repairRounds.perPlan} on average for a request`),
      tile('Violations the validator blocked', String(m.blocked.total), 'Refused at Save or at an edit of a saved plan'),
      tile('Stopped by a limit', String(m.limits.toolCalls + m.limits.time + m.limits.repairRounds), `12 calls: ${m.limits.toolCalls}, 90 seconds: ${m.limits.time}, 2 repairs: ${m.limits.repairRounds}`),
      tile('Model errors and timeouts', String(m.model.errors + m.model.timeouts), `${count(m.model.errors, 'error')}, ${count(m.model.timeouts, 'timeout')} in ${count(m.model.calls, 'call')}. Busy and tried again: ${m.model.retries}. Plans scored by code: ${m.model.scoredByCode}`)),
    el('section', { class: 'panel' }, el('h2', {}, 'Plans returned in each hour'), plansChart(m.plansPerHour),
      el('details', {}, el('summary', {}, 'Show as a table'), table(['Hour (UTC+7)', 'Plans'], m.plansPerHour.filter((entry) => entry.plans).map((entry) => [dayHour.format(new Date(entry.hour)), String(entry.plans)]), 'No plan in this time range.'))),
    el('div', { class: 'two' },
      el('section', { class: 'panel' }, el('h2', {}, 'Rules that blocked a Save'), table(['Rule', 'Times'], ruleRows(m.blocked.byRule), 'No Save was refused.')),
      el('section', { class: 'panel' }, el('h2', {}, 'Rules the agent repaired'), table(['Rule', 'Rounds'], ruleRows(m.repairRounds.byRule), 'No repair was needed.'))),
    el('section', { class: 'panel' }, el('h2', {}, 'Alert history'),
      table(['Time (UTC+7)', 'What', 'Measured', 'Run'], m.alerts.map((entry) => [at(entry.time),
        entry.event === 'alert.fired' ? badge('Fired', 'bad') : entry.event === 'alert.resolved' ? badge('Resolved', 'good') : badge(entry.delivered ? 'Notification sent' : 'Notification not sent', entry.delivered ? '' : 'bad'),
        entry.event === 'alert.sent' ? (entry.status ? `HTTP ${entry.status}` : entry.reason ?? '') : `${percent(entry.value)} of ${entry.runs} within ${entry.withinMs / 1_000} s, target ${percent(entry.target)}`,
        entry.id ? runLink(entry.id) : '']), 'The alert has not fired.')),
    el('section', { class: 'panel' }, el('h2', {}, 'Latest runs'),
      table(['Time (UTC+7)', 'Mode', 'State', 'Agent time', 'Run'], (runs.body?.runs ?? []).map((run) => [at(run.time), run.mode, badge(run.saved ? 'saved' : run.state, run.state === 'failed' ? 'bad' : run.saved ? 'good' : ''), duration(run.elapsedMs), runLink(run.id)]), 'No run yet.')));
  dashboard.hidden = false;
}

$('#find').addEventListener('submit', (event) => {
  event.preventDefault();
  location.assign(`/ops.html?id=${encodeURIComponent(new FormData(event.target).get('id').trim())}`);
});

startPage({
  title: 'Sign in to see the operations pages',
  onSignedIn: async () => {
    const id = new URLSearchParams(location.search).get('id');
    if (id) { $('#find').elements.id.value = id; await showRun(id); } else await showDashboard();
  }
});
