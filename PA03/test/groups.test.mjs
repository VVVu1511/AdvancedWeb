import assert from 'node:assert/strict';
import test from 'node:test';
import { GroupStore } from '../src/groups.mjs';
import { createGroupApi } from '../src/groups-api.mjs';

test('an owner can create a group, share an invite link, and members can join', () => {
  const groups = new GroupStore();
  const { id, inviteToken } = groups.create({ ownerId: 'vu', totalCapVnd: 2000000, inviteToken: 'team-link' });
  const joined = groups.join(inviteToken, 'thai');
  assert.equal(joined.id, id);
  assert.equal(joined.totalCapVnd, 2000000);
  assert.deepEqual(joined.members.map((member) => member.userId).sort(), ['thai', 'vu']);
  assert.ok(groups.invite(id, 'vu'));
  assert.equal(groups.invite(id, 'thai'), null);
});

test('only the member whose cap changes is authorized to set it', () => {
  const groups = new GroupStore();
  const { id, inviteToken } = groups.create({ ownerId: 'vu', totalCapVnd: 2000000, inviteToken: 'team-link' });
  groups.join(inviteToken, 'thai');
  assert.deepEqual(groups.setPersonalCap(id, 'vu', 'thai', 300000), { ok: false, code: 'cap-owner-required' });
  assert.deepEqual(groups.setPersonalCap(id, 'thai', 'thai', -1), { ok: false, code: 'invalid-cap' });
  assert.equal(groups.setPersonalCap(id, 'thai', 'thai', 300000).ok, true);
  assert.equal(groups.view(id, 'vu').members.find((member) => member.userId === 'thai').spendingCapVnd, 300000);
});

test('a non-member cannot inspect or update a group', () => {
  const groups = new GroupStore();
  const { id } = groups.create({ ownerId: 'vu', totalCapVnd: 2000000 });
  assert.equal(groups.view(id, 'linh'), null);
  assert.deepEqual(groups.setPersonalCap(id, 'linh', 'linh', 1), { ok: false, code: 'group-not-found-or-not-member' });
});

test('the API authenticates group changes and refuses changing another member cap', () => {
  const api = createGroupApi();
  assert.equal(api.handle({ method: 'POST', path: '/groups', body: { totalCapVnd: 1 } }).status, 401);
  const ownerHeaders = { authorization: 'Bearer user:vu' };
  const created = api.handle({ method: 'POST', path: '/groups', headers: ownerHeaders, body: { totalCapVnd: 900000 } });
  const invite = api.handle({ method: 'POST', path: `/groups/${created.body.id}/invites`, headers: ownerHeaders });
  assert.equal(api.handle({ method: 'POST', path: `/group-invites/${invite.body.inviteToken}/join`, headers: { authorization: 'Bearer user:thai' } }).status, 200);
  const blocked = api.handle({ method: 'PATCH', path: `/groups/${created.body.id}/members/thai/cap`, headers: ownerHeaders, body: { spendingCapVnd: 1 } });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.type, 'https://ai-travel-planner.example/problems/cap-owner-required');
});
