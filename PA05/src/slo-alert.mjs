// The service level objective and the alert that watches it (PA5.md).
//
//   At least 90% of plan requests return a plan scored by the model within 60
//   seconds, over the last 24 hours, judged once there are 3 requests or more.
//
// A request that failed, hit a limit or never finished is a miss. So is a plan
// that plain code scored: a model that is down is given up at 45 seconds, so
// judged by time alone its plans would all be good and nobody would be told
// (docs/observability/README.md). The alert is
// checked when a request ends, so it needs no timer and works on a host that
// sleeps. Its state is read from the event log: alert.fired without a later
// alert.resolved means it is firing, also after a restart.

const dayMs = 24 * 60 * 60_000;
// The agent stops at 90 seconds. A request with no end after two minutes died
// with its server.
const LOST_MS = 120_000;

export const SLO = Object.freeze({ name: 'plan-within-60s', target: 0.9, withinMs: 60_000, windowMs: dayMs, minRuns: 3 });

// ATP_SLO_SECONDS changes the time limit, to rehearse the alert on real
// requests: every alert line carries the limit it was judged with.
export function readSlo(env = {}) {
  if (!env.ATP_SLO_SECONDS) return SLO;
  const seconds = Number(env.ATP_SLO_SECONDS);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 90) throw new Error('ATP_SLO_SECONDS must be a number above 0 and at most 90.');
  return Object.freeze({ ...SLO, name: `plan-within-${seconds}s`, withinMs: seconds * 1_000 });
}

// One entry for each plan request, oldest first:
//   { id, time, state: 'returned' | 'failed' | 'refused' | 'running', elapsedMs,
//     limitHit, scoredBy?: 'model' | 'code' }
// A request is phase A (POST /plans) and, once its owner confirms, phase B. A
// refusal is something the user can change (too many pins, no open place), so
// it is neither a success nor a miss.
export function planRequests(entries, { now = Date.now() } = {}) {
  const requests = [];
  const open = new Map();
  for (const entry of entries) {
    if (entry.event === 'agent.started' && entry.phase === 'candidates') {
      const request = { id: entry.id, time: entry.time, state: 'running', elapsedMs: null, limitHit: null };
      requests.push(request);
      open.set(entry.id, request);
    } else if (entry.event === 'agent.finished') {
      let request = open.get(entry.id);
      if (!request) {
        request = { id: entry.id, time: entry.time, state: 'running', elapsedMs: null, limitHit: null };
        requests.push(request);
        open.set(entry.id, request);
      }
      if (entry.phase === 'schedule' && entry.outcome === 'refused') continue;
      request.state = { ok: 'returned', refused: 'refused' }[entry.outcome] ?? 'failed';
      request.elapsedMs = entry.elapsedMs;
      request.limitHit = entry.limitHit ?? null;
      request.scoredBy = entry.scoredBy ?? request.scoredBy ?? null;
    }
  }
  for (const request of requests) if (request.state === 'running' && now - Date.parse(request.time) > LOST_MS) request.state = 'failed';
  return requests;
}

export function evaluateSlo(entries, { slo = SLO, now = Date.now() } = {}) {
  const judged = planRequests(entries, { now }).filter((request) => Date.parse(request.time) > now - slo.windowMs && (request.state === 'returned' || request.state === 'failed'));
  const good = judged.filter((request) => request.state === 'returned' && request.scoredBy !== 'code' && request.elapsedMs <= slo.withinMs).length;
  const share = judged.length ? good / judged.length : null;
  const enough = judged.length >= slo.minRuns;
  return { name: slo.name, target: slo.target, withinMs: slo.withinMs, windowHours: slo.windowMs / 3_600_000, minRuns: slo.minRuns, runs: judged.length, good, share, enough, met: enough ? share >= slo.target : null };
}

export function alertHistory(entries) {
  return entries.filter((entry) => ['alert.fired', 'alert.resolved', 'alert.sent'].includes(entry.event));
}

export function isFiring(entries) {
  return entries.filter((entry) => entry.event === 'alert.fired' || entry.event === 'alert.resolved').at(-1)?.event === 'alert.fired';
}

const percent = (share) => `${Math.round(share * 1_000) / 10}%`;

// ATP_ALERT_WEBHOOK: a Discord webhook. The address is a secret, so it is
// never written to the log. A failed delivery is logged and never breaks the
// request that caused it.
export function createAlert({ events, slo = SLO, webhook = null, fetchImpl = fetch, now = () => Date.now(), timeoutMs = 5_000 }) {
  let sending = false;

  async function send(text, id) {
    if (!webhook) {
      events.emit('alert.sent', { id, level: 'warn', delivered: false, reason: 'no-webhook' });
      return;
    }
    let status = null;
    try {
      const response = await fetchImpl(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text }), signal: AbortSignal.timeout(timeoutMs) });
      status = response.status;
    } catch { /* logged below, without the address an error message may hold */ }
    const delivered = status !== null && status >= 200 && status < 300;
    events.emit('alert.sent', { id, level: delivered ? 'info' : 'error', delivered, status, ...(status === null ? { reason: 'unreachable' } : {}) });
  }

  // Whether the last change still has to be told. With no answer logged yet the
  // sending may be under way, so it gets a minute.
  function undelivered(change, deliveries) {
    if (sending || !change) return false;
    const last = deliveries.filter((entry) => entry.time >= change.time).at(-1);
    return last ? !last.delivered : now() - Date.parse(change.time) > 60_000;
  }

  return Object.freeze({
    // Called with the id of the request that just ended. Resolves when a
    // notification, if any, was sent.
    async check(id = null) {
      // Only the lines it judges: the whole log grows with every tool call.
      // The sort is stable, so a start stays before the end of the same ms.
      const read = (names) => names.flatMap((event) => events.query({ event })).sort((first, second) => first.time.localeCompare(second.time));
      const entries = read(['agent.started', 'agent.finished']);
      const state = evaluateSlo(entries, { slo, now: now() });
      if (!state.enough) return state;
      const changes = read(['alert.fired', 'alert.resolved']);
      const changed = state.met === isFiring(changes);
      // A notification the webhook refused, or that a restart cut off, is sent
      // again after the next request.
      if (!changed && !(webhook && undelivered(changes.at(-1), read(['alert.sent'])))) return state;
      const fields = { id, slo: state.name, value: Number(state.share.toFixed(4)), target: state.target, withinMs: state.withinMs, runs: state.runs };
      const measured = `${percent(state.share)} of the last ${state.runs} plan requests returned a plan scored by the model within ${state.withinMs / 1_000} s (target ${percent(state.target)}).`;
      if (changed) events.emit(state.met ? 'alert.resolved' : 'alert.fired', { ...fields, level: state.met ? 'info' : 'error' });
      sending = true;
      try {
        await send(`${state.met ? 'RESOLVED' : 'ALERT'} AI Travel Planner: ${measured} Run ${id ?? 'unknown'}, ${new Date(now()).toISOString()}.`, id);
      } finally { sending = false; }
      return state;
    }
  });
}
