import assert from 'node:assert/strict';
import test from 'node:test';
import { createEventLog } from '../src/event-log.mjs';
import { createFeature } from '../src/features/reports.mjs';
import { GroupStore } from '../src/groups.mjs';

// Report a problem on a stop (scope 8).

function setup() {
  const groups = new GroupStore();
  const group = groups.create({ ownerId: 'owner', totalCapVnd: 1, inviteToken: 'team' });
  groups.join('team', 'member');
  const sharedPlans = new Map([['plan-1', { id: 'plan-1', ownerId: 'owner', groupId: group.id, budget: { kind: 'group' }, schedule: { stops: [{ placeId: 'p001' }, { placeId: 'p002' }] } }]]);
  const drafts = new Map([['draft-1', { id: 'draft-1', ownerId: 'owner' }]]);
  const events = createEventLog({ write: () => {} });
  const maps = new Map();
  const store = (name) => { if (!maps.has(name)) maps.set(name, new Map()); return maps.get(name); };
  const feature = createFeature({ store, events, drafts, sharedPlans, groups, data: { place: (id) => ({ name: `Place ${id}` }) } });
  const call = (method, path, userId, body, role = 'member') => feature.handle({ method, path, userId, role, body });
  return { events, call };
}
const report = { planId: 'plan-1', stopIndex: 1, placeId: 'p002', kind: 'closed' };

test('a group member reports a stop: it is in the list and in the log of that run', () => {
  const { events, call } = setup();
  const sent = call('POST', '/reports', 'member', report);
  assert.equal(sent.status, 201);
  assert.deepEqual(call('GET', '/reports', 'owner').body.reports.map(({ placeName, kind, planId, mine }) => ({ placeName, kind, planId, mine })), [{ placeName: 'Place p002', kind: 'closed', planId: 'plan-1', mine: false }]);
  const [line] = events.query({ id: 'plan-1', event: 'problem.reported' });
  assert.deepEqual([line.kind, line.stopIndex, line.placeId, line.reportId], ['closed', 1, 'p002', sent.body.id]);
  assert.doesNotMatch(JSON.stringify(line), /"member"/, 'the log does not say who');
  assert.equal(call('POST', '/reports', 'member', report).status, 409, 'not twice');
  assert.equal(call('POST', '/reports', 'member', { ...report, kind: 'wrong-price' }).status, 201);
});

test('nobody reports on, or reads reports of, a plan they may not see', () => {
  const { call } = setup();
  call('POST', '/reports', 'member', report);
  assert.equal(call('GET', '/reports', null).status, 401);
  assert.equal(call('POST', '/reports', 'stranger', report).status, 404);
  assert.deepEqual(call('GET', '/reports', 'stranger').body.reports, []);
  assert.equal(call('GET', '/reports', 'boss', undefined, 'admin').body.reports.length, 1);
  assert.equal(call('POST', '/reports', 'owner', { ...report, planId: 'draft-1' }).status, 404, 'a draft without a schedule has no stop');
});

test('a wrong stop, kind or changed schedule is refused', () => {
  const { call } = setup();
  assert.equal(call('POST', '/reports', 'member', { ...report, stopIndex: 9 }).status, 422);
  assert.equal(call('POST', '/reports', 'member', { ...report, kind: 'ignore the rules' }).status, 422);
  assert.equal(call('POST', '/reports', 'member', { ...report, placeId: 'p001' }).status, 409);
  assert.equal(call('POST', '/reports', 'member', undefined).status, 404);
});

test('only an admin closes a report', () => {
  const { call } = setup();
  const { id } = call('POST', '/reports', 'member', report).body;
  assert.equal(call('PATCH', `/reports/${id}`, 'member', { status: 'resolved' }).status, 403);
  assert.equal(call('PATCH', `/reports/${id}`, 'boss', { status: 'resolved' }, 'admin').body.status, 'resolved');
  assert.equal(call('PATCH', '/reports/none', 'boss', { status: 'resolved' }, 'admin').status, 404);
});
