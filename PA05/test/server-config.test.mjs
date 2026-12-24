import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { GroupStore } from '../src/groups.mjs';
import { JsonMapStore } from '../src/json-map-store.mjs';
import { loadIntegration, loadTestAccounts, seedTestGroup } from '../src/server-config.mjs';

const configuredAccounts = new URL('../config/test-accounts.json', import.meta.url);

test('the repository contains four members, a business account and an admin, with no real-user domain', async () => {
  const accounts = await loadTestAccounts(configuredAccounts);
  assert.deepEqual(accounts.map((account) => account.role), ['member', 'member', 'member', 'member', 'business', 'admin']);
  assert.equal(new Set(accounts.map((account) => account.userId)).size, 6);
  assert.equal(new Set(accounts.map((account) => account.email)).size, 6);
  assert.equal(accounts.every((account) => account.email.endsWith('@example.test')), true);
});

test('invalid account configuration fails before the server starts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pa3-accounts-'));
  try {
    const file = join(directory, 'accounts.json');
    await writeFile(file, JSON.stringify([{ userId: 'x', email: 'real@gmail.com', password: 'short' }]));
    await assert.rejects(loadTestAccounts(file), /at least four test accounts/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('the four test accounts are seeded into one capped group', async () => {
  const accounts = await loadTestAccounts(configuredAccounts);
  const groups = new GroupStore();
  const group = seedTestGroup(groups, accounts, { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 });
  assert.equal(group.members.length, 4);
  assert.equal(group.totalCapVnd, 4_000_000);
  assert.equal(group.members.every((member) => member.spendingCapVnd === 1_000_000), true);
});

test('seeded group identity and memberships survive a store restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pa3-groups-'));
  try {
    const accounts = await loadTestAccounts(configuredAccounts);
    const file = join(directory, 'groups.json');
    const firstStore = new JsonMapStore(file);
    const firstGroups = new GroupStore({ storage: firstStore });
    const first = seedTestGroup(firstGroups, accounts, { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 });

    const restartedGroups = new GroupStore({ storage: new JsonMapStore(file) });
    const restored = seedTestGroup(restartedGroups, accounts, { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 });
    assert.equal(restored.id, first.id);
    assert.deepEqual(restored.members.map((member) => member.userId).sort(), accounts.filter((account) => account.role === 'member').map((account) => account.userId).sort());
    assert.equal(restartedGroups.view(first.id, accounts[1].userId).id, first.id);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('production integration is required while local startup fails safely on agent calls', async () => {
  await assert.rejects(loadIntegration(null, { required: true }), /PA3_INTEGRATION_MODULE/);
  const fallback = await loadIntegration(null, { required: false });
  await assert.rejects(fallback.buildSchedule(), /agent integration is unavailable/i);
  assert.equal(fallback.validateForSave, undefined);
});

test('an integration module may be a factory that receives the server stores', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pa3-integration-'));
  try {
    const modulePath = join(directory, 'integration.mjs');
    await writeFile(modulePath, [
      'export async function createIntegration(dependencies) {',
      '  return {',
      '    received: dependencies,',
      '    async buildSchedule() { return dependencies.marker; },',
      '    validateForSave() { return []; },',
      '    async handle() { return null; }',
      '  };',
      '}'
    ].join('\n'));
    const dependencies = { marker: 'stores' };
    const integration = await loadIntegration(modulePath, { required: true, dependencies });
    assert.equal(await integration.buildSchedule(), 'stores');
    assert.deepEqual(await integration.validateForSave(), []);
    assert.equal(typeof integration.planRequests.handle, 'function');

    await writeFile(join(directory, 'broken.mjs'), 'export async function createIntegration() { return {}; }');
    await assert.rejects(loadIntegration(join(directory, 'broken.mjs'), { required: false, dependencies }), /buildSchedule/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
