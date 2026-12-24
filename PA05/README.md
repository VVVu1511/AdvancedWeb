# AI Travel Planner PA#5

This directory is the PA#5 build of AI Travel Planner: the rest of the scope, the observability and the final deployment. It started as a copy of `PA04/` at `ee16c9e`. [`../PA5.md`](../PA5.md) is the submission record, [`TEAM_WORK_PLAN.md`](TEAM_WORK_PLAN.md) says who owns what, and [`docs/pa5-contracts.md`](docs/pa5-contracts.md) holds the contracts between the three workstreams. The sections below describe the PA#4 parts, which still work. Since PA#5: `/ops.html` (logs, traces, dashboard; admin), `/report.html` and `/companions.html`, described in [`docs/agent.md`](docs/agent.md) and the contracts.

## Held-out run

- **Command**, from this directory after `npm ci`: `npm run plan -- --data <data folder> --requests <requests.jsonl> --out <folder>`. It writes `plans.jsonl` and `tool-log.jsonl` in the eval's formats. The forecast is read from `<data folder>/weather.json`.
- **Model host:** `generativelanguage.googleapis.com` (HTTPS, port 443), the Gemini API. The only variable the command needs is `GEMINI_API_KEY` (`marking.env`). With `ATP_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` the same command calls Claude instead, and the host is `api.anthropic.com`. When the container reaches the host through a proxy, `HTTPS_PROXY` (or `HTTP_PROXY`, `NO_PROXY`) is honoured.
- **When the model fails:** a model call that errors, is refused twice or runs past 45 seconds is replaced by code scoring, so every request still gets a plan that went through `compute_cost` and `validate_plan`; the plan line says `"scoredBy": "code"` and `summary.json` counts them. Requests run one at a time; `seconds` is each request's wall time.

## Requirements

- Node.js 22 or newer
- No network access is required for the test suite

## Tests

```sh
npm test
```

The same command runs in CI for pull requests to `main` (`PA4.md`, *Eval gate in CI*).

## Local server

```sh
npm start
```

The server loads the published data, creates the four public test accounts in `config/test-accounts.json`, seeds one capped group, and stores groups, drafts, and shared plans under `PA3_STATE_DIR`. Group IDs, memberships, caps, and invite links are restored before seeding, so saved group plans remain accessible after a restart. `.env.example` documents the available environment variables. Login uses an HttpOnly same-site cookie. Development mode starts without an agent so the browser, sessions, groups, and health check can be tested. An agent call fails with a controlled error.

Production mode requires `PA3_INTEGRATION_MODULE`. That module must export `buildSchedule` and the fixed `validateForSave`, or a `createIntegration` factory that returns them; the server refuses to start without both. This prevents an incomplete deployment from being used as submission evidence.

The team's module is `src/team-integration.mjs`. With it, and `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY` with `ATP_PROVIDER=anthropic`) set on the server, a signed-in user without a plan sees the trip request form; `POST /plans` runs the agent and opens the 8 to 12 candidates. See `docs/agent.md` and `docs/contracts.md` (C11).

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

- **Model:** Gemini (`gemini-3.5-flash-lite` by default), server side only, over HTTPS with the key in a header (`src/gemini-model.mjs`); the provider is chosen by `src/model-factory.mjs` (`ATP_PROVIDER`, else the key that is set). Claude Opus 5.5 (`claude-opus-5-5`, `@anthropic-ai/sdk`) stays available with `ATP_PROVIDER=anthropic`. Override the model id with `ATP_MODEL`. The first real run with Gemini (the six injection requests) cost nothing on the free tier; no paid price is claimed for it.
- **Agent command:** `npm run plan -- --data shared-data --requests <requests.jsonl> --out <folder> [--weather <file>]`. It reads the lecturer's request and weather formats and writes `plans.jsonl` and `tool-log.jsonl` in the eval's formats, plus `model-log.jsonl` and `summary.json`. `npm run plan:dev` then `npm run eval:dev` run it and the published `eval.mjs` on the dev set; `plan:team`/`eval:team`, `plan:rain`/`eval:rain` and `plan:injection`/`eval:injection`/`check:injection` do the same for the team's own requests in `evals/`.
- **Agent design:** the brief's fallback. Code calls the seven tools with the eval's arguments, the model scores and frames the places, and greedy code places the times within 12 tool calls. A fake-model run on the dev set passes `eval.mjs` with no violation (`test/plan-cli.test.mjs`).
- **Runs:** produced where they are needed and never committed (`runs/` is ignored): the CI gate runs the agent inside the job. The last committed PA#3 run (`PA03/runs/dev/`) passed `eval.mjs` with 117 of 117 tool calls with the correct structure and a p90 of 15.8 s.
- **Cost per plan:** measured on the committed dev-set run (`runs/dev/summary.json`): 91,004 input tokens × $4/M + 17,885 output tokens × $20/M = $0.364 + $0.358 = $0.722 for 12 plans, so **$0.060 per plan**. Each plan made one model call, of about 7,600 input and 1,500 output tokens. See `docs/agent.md`.

The four public test accounts in `PA3.md` are configured on the deployment and share one persisted group.

`docs/deployment.md` records the Railway service, volume and verification procedure.
