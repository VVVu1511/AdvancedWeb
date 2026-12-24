import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createPa3Application } from './application.mjs';
import { createEventLog } from './event-log.mjs';
import { loadFeatures } from './feature-registry.mjs';
import { GroupStore } from './groups.mjs';
import { createHttpServer } from './http.mjs';
import { JsonMapStore } from './json-map-store.mjs';
import { loadPlaceData } from './place-data.mjs';
import { loadProfiles } from './profiles.mjs';
import { createRunRegistry } from './run-registry.mjs';
import { loadIntegration, loadServerAccounts, seedTestGroup } from './server-config.mjs';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be an integer from 1 to 65535.');

const production = process.env.NODE_ENV === 'production';
const stateDirectory = process.env.PA3_STATE_DIR ?? fileURLToPath(new URL('../var/', import.meta.url));
await mkdir(stateDirectory, { recursive: true });

const accounts = await loadServerAccounts({ localFile: new URL('../config/test-accounts.json', import.meta.url), production });
const data = await loadPlaceData(fileURLToPath(new URL('../shared-data/', import.meta.url)));
const groups = new GroupStore({ storage: new JsonMapStore(`${stateDirectory}/groups.json`) });
const demoGroup = seedTestGroup(groups, accounts, { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 });
const store = (name) => new JsonMapStore(`${stateDirectory}/${name}.json`);
const drafts = store('drafts');
const sharedPlans = store('shared-plans');
const events = createEventLog({ file: `${stateDirectory}/events.jsonl` });
const profiles = await loadProfiles(fileURLToPath(new URL('../data/profiles.json', import.meta.url)), { data, storage: store('profiles') });
const runs = createRunRegistry({ runs: store('runs'), drafts, events });
const integration = await loadIntegration(process.env.PA3_INTEGRATION_MODULE, {
  required: production,
  dependencies: { data, groups, drafts, profiles, runs, events, env: process.env }
});

// What every feature in src/features receives (docs/pa5-contracts.md, E3).
// users lists ids and roles only: never an email or a password.
const features = await loadFeatures({
  data, groups, drafts, sharedPlans, profiles, runs, events, store,
  users: accounts.map(({ userId, role }) => ({ userId, role })),
  env: process.env,
  now: () => Date.now()
});

const application = createPa3Application({
  accounts,
  groups,
  drafts,
  sharedPlans,
  data,
  buildSchedule: integration.buildSchedule,
  validateForSave: integration.validateForSave,
  planRequests: integration.planRequests,
  features,
  events,
  runs,
  secureCookies: production
});
const server = createHttpServer(application.app, {
  authenticate: application.authenticate,
  onError: (error, { method, path }) => events.emit('server.error', { level: 'error', method, path, error: error.message, at: error.stack?.split('\n')[1]?.trim() })
});

server.listen(port, '0.0.0.0', () => {
  process.stdout.write(`PA05 server listening on port ${port}; test group ${demoGroup.id}\n`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
