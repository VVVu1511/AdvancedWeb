import { randomUUID } from 'node:crypto';
import { matchPeople } from '../companion-match.mjs';
import { createModel, keyVariable } from '../model-factory.mjs';
import { formatVietnamInstant } from '../vn-time.mjs';

// Travel companions (brief, scope 10): only people who opted in, with an AI
// match score, block and report. There is no chat: the brief leaves it out.
//
//   GET    /companions               me, and the people I may see
//   PUT    /companions/me            { alias, from?, to? }: opt in or change
//   DELETE /companions/me            opt out: gone from every list at once
//   POST   /companions/matches       score the people I see
//   POST   /companions/:id/block     neither sees the other any more
//   DELETE /companions/:id/block     only the one who blocked can undo it
//   POST   /companions/:id/report    { reason }: also blocks
//   GET    /companions/reports       admin
//   PATCH  /companions/reports/:id   admin: { action: 'dismiss' | 'suspend' };
//                                    dismissing also undoes a removal
//
// Others see an alias the person chose, their interests and dates, and an id
// made for this page. An account id or an email is never sent. Someone who
// has not opted in sees nobody, so looking is as open as being seen.

export const prefix = '/companions';
export const REASONS = Object.freeze(['harassment', 'fake-profile', 'unsafe', 'other']);
const HOURLY_MATCHES = 10;

const problemBase = 'https://ai-travel-planner.example/problems/';
function problem(status, type, detail, headers = {}) {
  return { status, headers: { 'content-type': 'application/problem+json', ...headers }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail } };
}
const json = (status, body) => ({ status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body });

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

// Letters, digits, spaces and a few marks. No @ and no long number, so the
// alias cannot carry an email address or a phone number.
function readAlias(value) {
  const alias = typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  return /^[\p{L}\p{M}\p{N} .'-]{2,30}$/u.test(alias) && alias.replace(/\D/g, '').length < 6 ? alias : null;
}

function modelFrom(env) {
  return env[keyVariable(env)] || env.GOOGLE_API_KEY ? createModel({ env }) : null;
}

export function createFeature({ store, profiles, events, users = [], env = {}, model = modelFrom(env), now = () => Date.now(), newId = randomUUID }) {
  const people = store('companions');
  const blocks = store('companion-blocks');
  const reports = store('companion-reports');
  // Scores by the two interest lists: asking again costs no model call.
  const scores = new Map();
  const asked = new Map();
  const known = new Set(users.map((user) => user.userId));

  const active = (userId) => { const person = people.get(userId); return person?.optedIn && !person.suspended ? person : null; };
  const byId = (id) => [...people].find(([, person]) => person.id === id)?.[0] ?? null;
  const blockKey = (by, target) => `${by}>${target}`;
  const apart = (first, second) => blocks.has(blockKey(first, second)) || blocks.has(blockKey(second, first));
  const visibleTo = (userId) => (active(userId) ? [...people.keys()].filter((other) => other !== userId && active(other) && (!known.size || known.has(other)) && !apart(userId, other)) : []);
  const scoreKey = (mine, theirs) => `${[...mine].sort()}|${[...theirs].sort()}`;

  // A trip that is over is nobody's business any more.
  const today = () => formatVietnamInstant(now()).slice(0, 10);
  const datesOf = (person) => (person.to && person.to >= today() ? { from: person.from, to: person.to } : { from: null, to: null });

  function overlap(mine, theirs) {
    if (!mine.from || !theirs.from) return null;
    const from = mine.from > theirs.from ? mine.from : theirs.from;
    const to = mine.to < theirs.to ? mine.to : theirs.to;
    return from <= to ? { from, to } : null;
  }

  function listFor(userId) {
    const me = people.get(userId);
    const mine = profiles.get(userId).interests;
    return {
      me: me ? { optedIn: Boolean(me.optedIn), suspended: Boolean(me.suspended), alias: me.alias, from: me.from, to: me.to, interests: mine } : { optedIn: false, suspended: false, alias: '', from: null, to: null, interests: mine },
      companions: visibleTo(userId).map((other) => {
        const person = people.get(other);
        const { interests } = profiles.get(other);
        return { id: person.id, alias: person.alias, ...datesOf(person), interests, sharedInterests: interests.filter((interest) => mine.includes(interest)), sharedDates: overlap(datesOf(me), datesOf(person)), match: scores.get(scoreKey(mine, interests)) ?? null };
      }).sort((first, second) => (second.match?.score ?? -1) - (first.match?.score ?? -1) || first.alias.localeCompare(second.alias)),
      // Only the people this member blocked, so they can undo it.
      blocked: [...people].filter(([other]) => blocks.has(blockKey(userId, other))).map(([, person]) => ({ id: person.id, alias: person.alias }))
    };
  }

  function optIn(userId, body) {
    const alias = readAlias(body?.alias);
    if (!alias) return problem(422, 'invalid-companion', 'alias must be 2 to 30 letters, digits or spaces, without an email address or a phone number.');
    const from = body.from || null;
    const to = body.to || null;
    if ((from === null) !== (to === null) || (from !== null && (!isDate(from) || !isDate(to) || from > to))) return problem(422, 'invalid-companion', 'Give both travel dates, the first one not after the last, or neither.');
    if (to !== null && to < today()) return problem(422, 'invalid-companion', 'These travel dates are over. Give dates from today on, or none.');
    const before = people.get(userId);
    if (before?.suspended) return problem(403, 'companion-suspended', 'An admin has removed this account from travel companions.');
    people.set(userId, { id: before?.id ?? newId(), alias, from, to, optedIn: true, suspended: false });
    return json(200, listFor(userId));
  }

  async function score(userId) {
    const mine = profiles.get(userId).interests;
    const waiting = [...new Map(visibleTo(userId).map((other) => profiles.get(other).interests).map((interests) => [scoreKey(mine, interests), interests]))].filter(([key]) => !scores.has(key));
    if (waiting.length) {
      const recent = (asked.get(userId) ?? []).filter((time) => time > now() - 3_600_000);
      if (recent.length >= HOURLY_MATCHES) return problem(429, 'match-quota-reached', `You can ask for new match scores ${HOURLY_MATCHES} times an hour. Try again later.`, { 'retry-after': String(Math.ceil((recent[0] + 3_600_000 - now()) / 1_000)) });
      asked.set(userId, [...recent, now()]);
      const id = newId();
      const results = await matchPeople({ model, mine, people: waiting.map(([, interests]) => ({ interests })), log: (entry) => events.emit('companion.model', { ...entry, id, level: entry.error ? 'error' : 'info' }) });
      // A score by code is shown now but not kept, so the model gets another try.
      const kept = waiting.filter(([key], index) => { scores.set(key, results[index]); return results[index].scoredBy === 'code'; });
      const answer = json(200, listFor(userId));
      for (const [key] of kept) scores.delete(key);
      return answer;
    }
    return json(200, listFor(userId));
  }

  return {
    async handle({ method, path, userId, role, body }) {
      if (!userId) return problem(401, 'authentication-required', 'Sign in to look for travel companions.');

      if (path === '/companions/reports' || path.startsWith('/companions/reports/')) {
        if (role !== 'admin') return problem(403, 'admin-required', 'Only an admin can read these reports.');
        if (method === 'GET' && path === '/companions/reports') return json(200, { reports: [...reports.values()].sort((first, second) => second.reportedAt.localeCompare(first.reportedAt)).map(({ id, target, reason, status, reportedAt }) => ({ id, alias: people.get(target)?.alias ?? 'left', reason, status, reportedAt })) });
        const report = reports.get(path.slice('/companions/reports/'.length));
        if (method !== 'PATCH') return null;
        if (!report) return problem(404, 'report-not-found', 'There is no report with this id.');
        if (body?.action !== 'dismiss' && body?.action !== 'suspend') return problem(422, 'invalid-report', 'action must be dismiss or suspend.');
        if (body.action === 'suspend' && people.has(report.target)) people.set(report.target, { ...people.get(report.target), suspended: true });
        // Unless another report still holds it, dismissing lifts the removal.
        const held = [...reports.values()].some((other) => other.id !== report.id && other.target === report.target && other.status === 'suspended');
        if (body.action === 'dismiss' && report.status === 'suspended' && !held && people.has(report.target)) people.set(report.target, { ...people.get(report.target), suspended: false, optedIn: false });
        reports.set(report.id, { ...report, status: body.action === 'suspend' ? 'suspended' : 'dismissed' });
        return json(200, { id: report.id, status: reports.get(report.id).status });
      }

      if (method === 'GET' && path === '/companions') return json(200, listFor(userId));
      if (method === 'PUT' && path === '/companions/me') return optIn(userId, body);
      if (method === 'DELETE' && path === '/companions/me') {
        if (people.has(userId)) people.set(userId, { ...people.get(userId), optedIn: false });
        return json(200, listFor(userId));
      }
      if (method === 'POST' && path === '/companions/matches') {
        if (!active(userId)) return problem(403, 'opt-in-required', 'Opt in first: only people who can be seen may look.');
        return score(userId);
      }

      const action = /^\/companions\/([A-Za-z0-9_-]{1,80})\/(block|report)$/.exec(path);
      if (!action) return null;
      const target = byId(action[1]);
      const blockedByMe = target !== null && blocks.has(blockKey(userId, target));
      // Someone this member cannot see is answered like someone who does not
      // exist, so the answer never tells that they blocked this member.
      if (target === null || (!visibleTo(userId).includes(target) && !blockedByMe)) return problem(404, 'companion-not-found', 'There is no travel companion with this id.');
      if (action[2] === 'block') {
        if (method === 'POST') blocks.set(blockKey(userId, target), { at: new Date(now()).toISOString() });
        else if (method === 'DELETE') blocks.delete(blockKey(userId, target));
        else return null;
        return json(200, listFor(userId));
      }
      if (method !== 'POST') return null;
      if (!REASONS.includes(body?.reason)) return problem(422, 'invalid-report', `reason must be one of ${REASONS.join(', ')}.`);
      if ([...reports.values()].some((entry) => entry.by === userId && entry.target === target && entry.status === 'open')) return problem(409, 'already-reported', 'You have already reported this person, and an admin has not answered yet.');
      const report = { id: newId(), target, by: userId, reason: body.reason, status: 'open', reportedAt: new Date(now()).toISOString() };
      reports.set(report.id, report);
      blocks.set(blockKey(userId, target), { at: report.reportedAt });
      events.emit('companion.reported', { id: report.id, reason: report.reason });
      return json(201, listFor(userId));
    }
  };
}
