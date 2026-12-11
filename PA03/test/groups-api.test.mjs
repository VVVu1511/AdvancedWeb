import assert from 'node:assert/strict';
import test from 'node:test';
import { createGroupApi } from '../src/groups-api.mjs';
import { GroupStore } from '../src/groups.mjs';

// Reading groups (rubric criterion 1): the group screens list the caller's
// groups and show one with its total and every member's cap. Only members
// may read a group; anyone else gets 404, so a group id reveals nothing.

function setup() {
  const groups = new GroupStore();
  const api = createGroupApi({ groups });
  const call = (method, path, userId, body) => api.handle({ method, path, userId, body });
  return { groups, call };
}

test('a member lists their groups, each with its total, every member\'s cap and whether they own it', () => {
  const { call } = setup();
  const created = call('POST', '/groups', 'linh', { totalCapVnd: 3_000_000 });
  assert.equal(created.status, 201);
  const { id, inviteToken } = created.body;
  call('POST', `/group-invites/${inviteToken}/join`, 'thai');
  call('PATCH', `/groups/${id}/members/thai/cap`, 'thai', { spendingCapVnd: 800_000 });

  const mine = call('GET', '/groups', 'thai');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body, { groups: [{
    id,
    ownerId: 'linh',
    totalCapVnd: 3_000_000,
    isOwner: false,
    members: [{ userId: 'linh', spendingCapVnd: null }, { userId: 'thai', spendingCapVnd: 800_000 }]
  }] });
  assert.equal(call('GET', '/groups', 'linh').body.groups[0].isOwner, true);
  assert.deepEqual(call('GET', '/groups', 'vu').body, { groups: [] });
});

test('one group is read by its members only; anyone else gets 404', () => {
  const { call } = setup();
  const { id } = call('POST', '/groups', 'linh', { totalCapVnd: 1_000_000 }).body;
  const owner = call('GET', `/groups/${id}`, 'linh');
  assert.equal(owner.status, 200);
  assert.equal(owner.body.id, id);
  assert.equal(owner.body.isOwner, true);
  assert.equal(call('GET', `/groups/${id}`, 'vu').status, 404);
  assert.equal(call('GET', '/groups/no-such-group', 'linh').status, 404);
  assert.equal(call('GET', '/groups', null).status, 401);
});

test('the owner\'s invite link is the same token each time; a member who is not the owner is refused 403', () => {
  const { call } = setup();
  const { id, inviteToken } = call('POST', '/groups', 'linh', { totalCapVnd: 1_000_000 }).body;
  assert.equal(call('POST', `/groups/${id}/invites`, 'linh').body.inviteToken, inviteToken);
  call('POST', `/group-invites/${inviteToken}/join`, 'thai');
  assert.equal(call('POST', `/groups/${id}/invites`, 'thai').status, 403);
});

test('a malformed group id is 404, not a server error', () => {
  const { call } = setup();
  assert.equal(call('GET', '/groups/%E0%A4%A', 'linh').status, 404);
});
