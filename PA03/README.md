# AI Travel Planner PA#3

This directory contains the product owners' published place data, shared contracts, group caps, the backend Save validator, the planning agent with its seven tools and the agent command, and the two-stage confirmation flow. The committed real-model run on the dev set is in `runs/dev/`, and the published `eval.mjs` reports PASS on it. Submission is due Tuesday, December 15, 2026, 22:00. The public deployment and recording are still pending because the Fly account requires a payment method or prepaid credit before it will create the app.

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

Production mode requires `PA3_INTEGRATION_MODULE`. That module must export `buildSchedule` and the fixed `validateForSave`, or a `createIntegration` factory that returns them; the server refuses to start without both. This prevents an incomplete deployment from being used as submission evidence.

The team's module is `src/team-integration.mjs`. With it, and `ANTHROPIC_API_KEY` set on the server, a signed-in user without a plan sees the trip request form; `POST /plans` runs the agent and opens the 8 to 12 candidates. See `docs/agent.md` and `docs/contracts.md` (C11).

## Pages

- `/` plans a trip: the trip form, the first confirmation (pin or remove candidates) and the second (edit the schedule, then Save). A member of several groups picks the trip's group.
- `/search.html` searches the 150 checked places by name, type, district, price level, and a weekday and time they must be open. It needs no sign-in, and the filters stay in the URL.
- `/place.html?id=p001` shows one place: every opening period, the menu with prices, a map link and the photo credits.
- `/groups.html` lists your groups with each member's cap, creates a group, shows the owner's invite link, joins from a link and saves your own cap.

The routes behind them are in `docs/backend-contract.md`. The pages write data with `textContent` only and load no third-party script.

## Data

The current dataset is `shared-data/`: the product owners' `data/` folder at commit `50d277c` (checked 24/11/2026), the version the lecturer's dev set names, and the dev set's frozen `weather.json`. It contains 150 places, 602 menu items, and the asymmetric motorbike travel matrix. The lecturer's eval package is in `travel-eval/`. `test/published-data.test.mjs` pins every file of both folders by SHA-256 so formatting or line-ending changes fail the test suite.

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

- **Model:** Claude Opus 5.5 (`claude-opus-5-5`), server side only, through `@anthropic-ai/sdk`. Override with `ATP_MODEL`.
- **Agent command:** `npm run plan -- --data shared-data --requests <requests.jsonl> --out <folder> [--weather <file>]`. It reads the lecturer's request and weather formats and writes `plans.jsonl` and `tool-log.jsonl` in the eval's formats, plus `model-log.jsonl` and `summary.json`. `npm run plan:dev` then `npm run eval:dev` run it and the published `eval.mjs` on the dev set; `plan:team` and `eval:team` do the same for the six team requests in `runs/team/`.
- **Agent design:** the brief's fallback. Code calls the seven tools with the eval's arguments, the model scores and frames the places, and greedy code places the times within 12 tool calls. A fake-model run on the dev set passes `eval.mjs` with no violation (`test/plan-cli.test.mjs`).
- **Committed run:** `runs/dev/`, from `npm run plan:dev` with Claude Opus 5.5 on the lecturer's dev set. `runs/dev/eval-report.txt` is the `eval.mjs` report: **PASS**, 12 plans, no violation, 117 of 117 tool calls with the correct structure, p90 15.8 s, at most 11 tool calls in a plan. `npm run eval:dev` re-scores it.
- **Cost per plan:** measured on the committed dev-set run (`runs/dev/summary.json`): 91,004 input tokens × $4/M + 17,885 output tokens × $20/M = $0.364 + $0.358 = $0.722 for 12 plans, so **$0.060 per plan**. Each plan made one model call, of about 7,600 input and 1,500 output tokens. See `docs/agent.md`.

The deployment URL and the recording remain pending. The four public test accounts are configured and ready for deployment.

`docs/deployment.md` contains the single-machine persistent-volume deployment procedure. `npm run release:check` refuses release while the deployment URL, recording URL or final self-assessment is incomplete.
