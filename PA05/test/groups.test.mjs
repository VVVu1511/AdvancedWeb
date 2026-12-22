import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { GroupStore } from '../src/groups.mjs';
import { JsonMapStore } from '../src/json-map-store.mjs';
import { createGroupApi } from '../src/groups-api.mjs';

async function withStoreFile(assertion) {
  const directory = await mkdtemp(join(tmpdir(), 'pa3-groups-'));
  try {
    await assertion(join(directory, 'groups.json'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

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

test('an amount beyond a safe integer is refused, not silently accepted as "an integer"', () => {
  // A live probe sent totalCapVnd: 99_999_999_999_999_999_999 to our own
  // deployment's POST /groups and got 201: every double past 2^53 has no
  // fractional part, so Number.isInteger alone waves it through.
  const unsafe = 99_999_999_999_999_999_999;
  assert.equal(Number.isInteger(unsafe), true);
  assert.equal(Number.isSafeInteger(unsafe), false);
  assert.throws(() => new GroupStore().create({ ownerId: 'vu', totalCapVnd: unsafe }), TypeError);

  const groups = new GroupStore();
  const { id, inviteToken } = groups.create({ ownerId: 'vu', totalCapVnd: 2000000, inviteToken: 'team-link' });
  groups.join(inviteToken, 'thai');
  assert.deepEqual(groups.setPersonalCap(id, 'thai', 'thai', unsafe), { ok: false, code: 'invalid-cap' });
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
  const created = api.handle({ method: 'POST', path: '/groups', userId: 'vu', body: { totalCapVnd: 900000 } });
  const invite = api.handle({ method: 'POST', path: `/groups/${created.body.id}/invites`, userId: 'vu' });
  assert.equal(api.handle({ method: 'POST', path: `/group-invites/${invite.body.inviteToken}/join`, userId: 'thai' }).status, 200);
  const blocked = api.handle({ method: 'PATCH', path: `/groups/${created.body.id}/members/thai/cap`, userId: 'vu', body: { spendingCapVnd: 1 } });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.type, 'https://ai-travel-planner.example/problems/cap-owner-required');
});

// GroupStore.findOwned() tests

test('findOwned returns the group owned by a user', () => {
  const groups = new GroupStore();
  const { id: groupId } = groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000 });
  const found = groups.findOwned('vu');
  assert.equal(found.id, groupId);
  assert.equal(found.ownerId, 'vu');
  assert.equal(found.totalCapVnd, 2_000_000);
});

test('findOwned returns null for a user who owns no groups', () => {
  const groups = new GroupStore();
  groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000 });
  groups.join(groups.invite(groups.create({ ownerId: 'vu', totalCapVnd: 1_000_000 }).id, 'vu'), 'linh');
  assert.equal(groups.findOwned('linh'), null);
});

test('findOwned returns null when no groups exist', () => {
  const groups = new GroupStore();
  assert.equal(groups.findOwned('vu'), null);
});

test('findOwned returns the first owned group when a user owns multiple', () => {
  const groups = new GroupStore();
  groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000 });
  groups.create({ ownerId: 'vu', totalCapVnd: 1_000_000 });
  const found = groups.findOwned('vu');
  assert.equal(found.ownerId, 'vu');
  assert.equal(found.totalCapVnd, 2_000_000);
});

// GroupStore + JsonMapStore persistence tests

test('group creation survives storage restart', async () => withStoreFile(async (filePath) => {
  const storage = new JsonMapStore(filePath);
  const groups = new GroupStore({ storage });
  const { id: groupId, inviteToken } = groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000, inviteToken: 'team-link' });

  const reloaded = new GroupStore({ storage: new JsonMapStore(filePath) });
  const found = reloaded.findOwned('vu');
  assert.equal(found.id, groupId);
  assert.equal(found.totalCapVnd, 2_000_000);
  assert.equal(found.ownerId, 'vu');
  assert.equal(found.members.length, 1);
  assert.equal(found.members[0].userId, 'vu');
  assert.equal(found.members[0].spendingCapVnd, null);
}));

test('invite IDs are stable across storage restart', async () => withStoreFile(async (filePath) => {
  const storage = new JsonMapStore(filePath);
  const groups = new GroupStore({ storage });
  const { id: groupId } = groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000 });

  // First call to invite generates and persists a token.
  const token = groups.invite(groupId, 'vu');
  assert.equal(typeof token, 'string');
  assert.ok(token.length > 0);

  // After restart, invite() returns the same persisted token instead of generating a new one.
  const reloaded = new GroupStore({ storage: new JsonMapStore(filePath) });
  assert.equal(reloaded.invite(groupId, 'vu'), token);
}));

test('persisted invite token can be used to join after restart', async () => withStoreFile(async (filePath) => {
  const storage = new JsonMapStore(filePath);
  const groups = new GroupStore({ storage });
  const { id: groupId, inviteToken } = groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000, inviteToken: 'team-link' });

  const reloaded = new GroupStore({ storage: new JsonMapStore(filePath) });

  // The invite token created before restart is still valid and lets a member join.
  const joined = reloaded.join(inviteToken, 'thai');
  assert.equal(joined.id, groupId);
  assert.equal(joined.totalCapVnd, 2_000_000);
  assert.deepEqual(joined.members.map((member) => member.userId).sort(), ['thai', 'vu']);

  // A second join with the same token is a no-op (member already present).
  const again = reloaded.join(inviteToken, 'thai');
  assert.equal(again.id, groupId);
}));

test('joined members and personal caps survive storage restart', async () => withStoreFile(async (filePath) => {
  const storage = new JsonMapStore(filePath);
  const groups = new GroupStore({ storage });
  const { id: groupId, inviteToken } = groups.create({ ownerId: 'vu', totalCapVnd: 2_000_000, inviteToken: 'team-link' });
  groups.join(inviteToken, 'thai');
  groups.setPersonalCap(groupId, 'thai', 'thai', 500_000);

  const reloaded = new GroupStore({ storage: new JsonMapStore(filePath) });
  const found = reloaded.findOwned('vu');
  assert.equal(found.members.length, 2);
  const thai = found.members.find((m) => m.userId === 'thai');
  assert.equal(thai.spendingCapVnd, 500_000);
  const vu = found.members.find((m) => m.userId === 'vu');
  assert.equal(vu.spendingCapVnd, null);
}));

// GroupStore.groupsOf() tests: the agent finds a member's group from the session.

test('groupsOf lists every group a user belongs to, owned or joined', () => {
  const groups = new GroupStore();
  const owned = groups.create({ ownerId: 'linh', totalCapVnd: 4_000_000, inviteToken: 'team' });
  groups.join('team', 'thai');
  const other = groups.create({ ownerId: 'vu', totalCapVnd: 1_000_000, inviteToken: 'other' });
  groups.join('other', 'thai');
  assert.deepEqual(groups.groupsOf('linh').map((group) => group.id), [owned.id]);
  assert.deepEqual(groups.groupsOf('thai').map((group) => group.id).sort(), [owned.id, other.id].sort());
  assert.deepEqual(groups.groupsOf('thai').find((group) => group.id === owned.id).members.map((member) => member.userId), ['linh', 'thai']);
  assert.deepEqual(groups.groupsOf('nobody'), []);
});
