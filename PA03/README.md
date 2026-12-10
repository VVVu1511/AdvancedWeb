# AI Travel Planner PA#3

This directory contains the product owners' published place data, shared contracts, group caps, backend Save validator, and Linh's two-stage confirmation flow. The real-model agent and evaluation command have not landed on `PA03` yet, so this branch is not ready for public deployment or submission.

## Requirements

- Node.js 22 or newer
- No network access is required for the test suite

## Tests

```sh
npm test
```

The same command runs in `.github/workflows/pa03-quality-gate.yml` for pull requests to `main`.

## Local server

```sh
npm start
```

The server loads the published data, creates the four public test accounts in `config/test-accounts.json`, seeds one capped group, and stores groups, drafts, and shared plans under `PA3_STATE_DIR`. Group IDs, memberships, caps, and invite links are restored before seeding, so saved group plans remain accessible after a restart. `.env.example` documents the available environment variables. Login uses an HttpOnly same-site cookie. Development mode starts without an agent so the browser, sessions, groups, and health check can be tested. An agent call fails with a controlled error.

Production mode requires `PA3_INTEGRATION_MODULE`. That module must export `buildSchedule` and the fixed `validateForSave`; the server refuses to start without both. This prevents an incomplete deployment from being used as submission evidence.

## Data

The current dataset is `atp-data-export/`, checked on 24/11/2026 and exported on 03/12/2026. It contains 150 places, 602 menu items, and the asymmetric motorbike travel matrix. `test/published-data.test.mjs` pins the published files by SHA-256 so formatting or line-ending changes fail the test suite.

The browser credits OpenStreetMap, Wikimedia, Open-Meteo, and OSRM.

Do not edit published data or `eval.mjs` after the team receives them. Record the exact dataset version in `PA3.md`.

## Confirmation integration

`docs/confirmation-contract.md` defines the draft object, schedule callback, routes, privacy rule, and Save behavior expected from the agent workstream.

Use `JsonMapStore` for deployment state:

```js
import { JsonMapStore } from './src/json-map-store.mjs';

const drafts = new JsonMapStore('/persistent-state/drafts.json');
const sharedPlans = new JsonMapStore('/persistent-state/shared-plans.json');
```

Pass both stores to `createConfirmationApi`. The host must persist that directory across restarts.

`JsonMapStore` supports one Node.js server process. The deployment must run one instance and mount `/persistent-state` on a persistent volume. Do not run several instances against the same JSON files. Move the stores to a database before scaling horizontally.

## Agent command and deployment

The agent command, model name, measured cost, committed JSONL run, deployment URL, and recording remain pending. The four public test accounts are configured and ready for deployment.
