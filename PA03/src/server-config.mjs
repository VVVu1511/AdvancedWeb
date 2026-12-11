import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function validAccount(account) {
  return Boolean(
    account
    && typeof account.userId === 'string'
    && account.userId
    && typeof account.email === 'string'
    && account.email.endsWith('@example.test')
    && typeof account.password === 'string'
    && account.password.length >= 12
  );
}

export async function loadTestAccounts(file) {
  const accounts = JSON.parse(await readFile(file, 'utf8'));
  if (
    !Array.isArray(accounts)
    || accounts.length !== 4
    || !accounts.every(validAccount)
    || new Set(accounts.map((account) => account.userId)).size !== 4
    || new Set(accounts.map((account) => account.email.toLowerCase())).size !== 4
  ) {
    throw new Error('The configuration must contain four test accounts with unique ids, unique @example.test emails and passwords of at least 12 characters.');
  }
  return accounts.map((account) => ({ ...account, email: account.email.toLowerCase() }));
}

export function seedTestGroup(groups, accounts, { totalCapVnd, personalCapVnd }) {
  const [owner, ...members] = accounts;
  const existing = groups.findOwned(owner.userId);
  if (existing) {
    const expectedMembers = new Set(accounts.map((account) => account.userId));
    if (existing.members.length !== expectedMembers.size || existing.members.some((member) => !expectedMembers.has(member.userId))) {
      throw new Error('The stored demo group does not match the configured test accounts.');
    }
    return existing;
  }
  const created = groups.create({ ownerId: owner.userId, totalCapVnd });
  groups.setPersonalCap(created.id, owner.userId, owner.userId, personalCapVnd);
  for (const member of members) {
    groups.join(created.inviteToken, member.userId);
    groups.setPersonalCap(created.id, member.userId, member.userId, personalCapVnd);
  }
  return groups.view(created.id, owner.userId);
}

// The integration module either exports buildSchedule and validateForSave, or
// a createIntegration(dependencies) factory that receives the server's stores
// and returns them together with an optional request handler for POST /plans
// (the agent service, docs/contracts.md C11).
export async function loadIntegration(modulePath, { required = false, dependencies = {} } = {}) {
  if (!modulePath) {
    if (required) throw new Error('PA3_INTEGRATION_MODULE is required in production.');
    return {
      async buildSchedule() { throw new Error('The agent integration is unavailable.'); },
      validateForSave: undefined,
      planRequests: null
    };
  }
  const url = modulePath.startsWith('file:') ? modulePath : pathToFileURL(resolve(modulePath)).href;
  const loaded = await import(url);
  const integration = typeof loaded.createIntegration === 'function' ? await loaded.createIntegration(dependencies) : loaded;
  if (typeof integration?.buildSchedule !== 'function') throw new Error('The integration module must export buildSchedule.');
  if (required && typeof integration.validateForSave !== 'function') throw new Error('The production integration module must export validateForSave.');
  return {
    buildSchedule: integration.buildSchedule,
    validateForSave: integration.validateForSave,
    planRequests: typeof integration.handle === 'function' ? { handle: integration.handle } : null
  };
}
