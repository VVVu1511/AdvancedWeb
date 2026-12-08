# AI Travel Planner PA#3

This directory contains the checked-place catalog, group caps, backend Save validator, and Linh's two-stage confirmation flow. The real-model agent and evaluation command have not landed on `PA03` yet, so this branch is not ready for public deployment or submission.

## Requirements

- Node.js 22 or newer
- No network access is required for the test suite

## Tests

```sh
npm test
```

The same command runs in `.github/workflows/pa03-quality-gate.yml` for pull requests to `main`.

## Data

The current dataset version is `team-fallback-2026-12-07` in `data/dataset.json`. It is fallback data, not the product owners' published set. The browser credits OpenStreetMap, Wikimedia, and Open-Meteo.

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

## Agent command and deployment

The agent command, model name, measured cost, committed JSONL run, deployment URL, and four test accounts remain pending. Add them only after the real agent and T4 evaluation work are merged and verified.
