import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createPa3Application } from './application.mjs';
import { GroupStore } from './groups.mjs';
import { createHttpServer } from './http.mjs';
import { JsonMapStore } from './json-map-store.mjs';
import { loadPlaceData } from './place-data.mjs';
import { loadIntegration, loadTestAccounts, seedTestGroup } from './server-config.mjs';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be an integer from 1 to 65535.');

const production = process.env.NODE_ENV === 'production';
const stateDirectory = process.env.PA3_STATE_DIR ?? fileURLToPath(new URL('../var/', import.meta.url));
await mkdir(stateDirectory, { recursive: true });

const accounts = await loadTestAccounts(new URL('../config/test-accounts.json', import.meta.url));
const data = await loadPlaceData(fileURLToPath(new URL('../atp-data-export/', import.meta.url)));
const groups = new GroupStore({ storage: new JsonMapStore(`${stateDirectory}/groups.json`) });
const demoGroup = seedTestGroup(groups, accounts, { totalCapVnd: 4_000_000, personalCapVnd: 1_000_000 });
const drafts = new JsonMapStore(`${stateDirectory}/drafts.json`);
const sharedPlans = new JsonMapStore(`${stateDirectory}/shared-plans.json`);
const integration = await loadIntegration(process.env.PA3_INTEGRATION_MODULE, {
  required: production,
  dependencies: { data, groups, drafts, env: process.env }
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
  secureCookies: production
});
const server = createHttpServer(application.app, { authenticate: application.authenticate });

server.listen(port, '0.0.0.0', () => {
  process.stdout.write(`PA03 server listening on port ${port}; test group ${demoGroup.id}\n`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
