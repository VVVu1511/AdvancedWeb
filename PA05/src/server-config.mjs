import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROLES = Object.freeze(['member', 'business', 'admin']);
// The demo group is seeded from the first four members of the file.
const GROUP_SIZE = 4;

function validAccount(account) {
  return Boolean(
    account
    && typeof account.userId === 'string'
    && account.userId
    && typeof account.email === 'string'
    && account.email.endsWith('@example.test')
    && typeof account.password === 'string'
    && account.password.length >= 12
    && ROLES.includes(account.role ?? 'member')
  );
}

export async function loadTestAccounts(file) {
  return readAccounts(await readFile(file, 'utf8'));
}

// The accounts of this server (docs/pa5-contracts.md, E8): ATP_ACCOUNTS_JSON
// (the JSON itself) or ATP_ACCOUNTS_FILE, else the file in the repository. The
// repository is public, so its business and admin passwords are too: in
// production those two roles come only from the environment.
export async function loadServerAccounts({ env = process.env, localFile, production = false }) {
  if (env.ATP_ACCOUNTS_JSON) return readAccounts(env.ATP_ACCOUNTS_JSON);
  if (env.ATP_ACCOUNTS_FILE) return loadTestAccounts(env.ATP_ACCOUNTS_FILE);
  const accounts = await loadTestAccounts(localFile);
  return production ? accounts.filter((account) => account.role === 'member') : accounts;
}

function readAccounts(text) {
  let accounts;
  // A JSON error quotes its input, which holds passwords: never repeat it.
  try { accounts = JSON.parse(text); } catch { throw new Error('The test accounts are not valid JSON.'); }
  if (
    !Array.isArray(accounts)
    || !accounts.every(validAccount)
    || accounts.filter((account) => (account.role ?? 'member') === 'member').length < GROUP_SIZE
    || new Set(accounts.map((account) => account.userId)).size !== accounts.length
    || new Set(accounts.map((account) => account.email.toLowerCase())).size !== accounts.length
  ) {
    throw new Error('The configuration must contain at least four test accounts with the role member, unique ids, unique @example.test emails, passwords of at least 12 characters and the role member, business or admin.');
  }
  return accounts.map((account) => ({ ...account, role: account.role ?? 'member', email: account.email.toLowerCase() }));
}

export function seedTestGroup(groups, accounts, { totalCapVnd, personalCapVnd }) {
  const [owner, ...members] = accounts.filter((account) => (account.role ?? 'member') === 'member').slice(0, GROUP_SIZE);
  const existing = groups.findOwned(owner.userId);
  if (existing) {
    // Someone who opened the invite link is a member too, so a group with more
    // members than the seed is normal and must not stop the server.
    const joined = new Set(existing.members.map((member) => member.userId));
    if (members.some((member) => !joined.has(member.userId))) throw new Error('The stored demo group does not match the configured test accounts.');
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
