# The planning agent, its tools and the agent command (T1–T4)

Owner: Thái. Status: 22/12/2026 (PA#5: the section "What PA#5 added"). Contracts it relies on: [`contracts.md`](contracts.md) v4, C1–C11.

## Design

The agent follows the fallback design the brief describes in section 5, which the rubric (criterion 2) accepts for full marks: **code calls the seven tools in a fixed order, the model scores the places and frames each day, and greedy code places the times**. The model never reads the data directly, never places a time and never adds up money.

Why this design:

- **The eval's tools take one place or one pair per call** (`get_menu { place }`, `get_travel_time { from, to }`, `get_weather { date }`). A model that placed the times itself would need the menu and the travel times of every place it considered, which is far more than 12 calls. Code that places the times calls only what the schedule it is building needs, and counts every call.
- **Each run fits the limits by construction.** The scheduler keeps calls back for the final checks and for one repair before it adds a stop (table below), so a run ends inside the limits, or with the best draft and a warning.
- **Every tool call is plain, deterministic code**, so each one is unit-tested with a fake model and no network, and every logged call has exactly the eval's arguments (`test/agent.test.mjs`).
- **The model's output is checked in code** (ids, dates, scores, no extra fields such as a cost) before anything uses it, with one retry that lists the errors. A model call that fails for a passing reason (overloaded, rate-limited, a server error, a dropped connection) is tried again at most twice, after 1 s and then 2 s, and never past the 90 seconds (`MODEL_RETRY`). A refusal, a bad key or a bad request is not tried again.

| Phase | Step | Tool calls |
| --- | --- | --- |
| A, candidates | `get_profile { member }` for the user who asks | 1 |
| | `search_places { date }` for each trip date: places open that day inside the trip hours that the budget can pay for, best match to the party's interests first, at most 20 | 1 per date |
| | model **score**: a score from 0 to 10 per member, a date and a part of the day (morning, afternoon, evening) for 8 to 12 places | 0 |
| *(user confirms: remove or pin)* | | |
| B, schedule | the pinned places' `get_menu { place }` first, so their money is kept | 1 per pin |
| | walk each date along the frame, pinned places first, then by score; a pinned place goes at the first time it opens, and pins in the same part of the day go in opening order. Per stop: `get_travel_time { from, to }` for the hop (cached), `get_menu { place }` (cheapest item; a ticket wins a tie), and `get_weather { date }` once per date, only for an outdoor stop inside the forecast window | 2 or 3 per stop |
| | `compute_cost { stops }` + `validate_plan { stops }` | 2 |
| B, repair (at most 2) | drop the stops the issues name, time the day again, then `compute_cost` + `validate_plan` | 2 each, plus any new hop |

**The call budget.** Before it adds a stop, the scheduler checks that the calls left cover the stop, the two final checks, every pinned place still to come and a first stop on every later date. A stop needs its menu call, and a ride call unless it is a day's first stop with no start place. A stop beyond those must also leave two calls for one repair. On a one-day trip that gives three stops in 10 calls; on three days, a stop on each day in at most 11.

**Pins and the budget.** Before phase B calls a tool, it checks that every pin fits with a stop on every day. If they do not, the user gets `422` `schedule-not-possible` (code `too-many-pins`), naming how many stops the trip has room for, and the draft stays in candidate review so they can pin fewer. With no start place, the calls hold 4 pins on a one-day trip, 3 on two days and 2 on three days, if their opening hours allow. If no confirmed place fits at all, the code is `no-stop-fits`.

**Placing a stop.** A stay is the place's typical duration, at most two hours and at least 30 minutes, inside one opening period of that day (the search clips the periods to the trip hours). It starts no earlier than the ride from the previous stop, or from the start place at the day start, and no earlier than the part of the day the model chose (afternoon 12:00, evening 17:00), unless only an earlier time fits. An outdoor stop keeps out of every hour above 60% rain. Money is checked with the code behind `compute_cost` (C2) before the stop is kept. When no framed place fits a date, the best confirmed place open that day is placed at the earliest time, so no day is empty.

**A day's first stop with no call to spare (PA#4).** Three evenings from a start place leave phase B six calls: the two final checks and a ride and a menu for each day's first stop. If a day's first try is a place that closes soon after the trip hours open, the ride is fetched, the stay no longer fits, and the day has no call left. So when the calls left for a day's first stop cover only one try, the places whose stay still fits after a 30-minute ride go first (nine rides in ten in the published matrix take 24 minutes or less); pins and the model's order are kept among them. `test/first-stop.test.mjs`.

**The model fails (PA#4, agent command only).** A model error, an answer refused after one retry, or a call still running at 45 seconds (`CLI_MODEL_CUTOFF_MS`; one call takes 11 to 16 seconds on the dev set, and the held-out run is timed) hands the scoring to plain code (`codeProposal`): per member 4, plus 3 for each of their interests the place has, minus 4 for a place they visited; the best 12, each framed on the open date with the fewest places so far. Its output goes through the same check as the model's, and phase B is unchanged, so the plan still goes through `compute_cost` and `validate_plan`. The run, the plan line and `summary.json` (`scoredByCode`) say so. Since PA#5 the web app does the same and tells the user (below). `--no-fallback` turns it off in the command. `test/model-failure.test.mjs`.

## Modules

| Module | What it does | Tests |
| --- | --- | --- |
| `src/profiles.mjs`, `data/profiles.json` | Member profiles: interests and visited places only. One per test account in `config/test-accounts.json`. | `test/profiles.test.mjs` |
| `src/agent-tools.mjs` | The seven tools, with the eval's arguments and strict checks. | `test/agent-tools.test.mjs` |
| `src/agent.mjs`, `src/agent-prompts.mjs` | Both phases, the scheduler, the repair loop and the three limits. | `test/agent.test.mjs` |
| `src/eval-format.mjs` | The lecturer's request, plan, stop and weather formats (C5). | `test/eval-format.test.mjs` |
| `src/model-factory.mjs` | Picks the provider from the environment (Gemini by default). | `test/model-factory.test.mjs` |
| `src/gemini-model.mjs` | The real model call to Gemini, on the server only, with a retry for a busy API. | `test/gemini-model.test.mjs`, `test/gemini-proxy.test.mjs` |
| `src/claude-model.mjs` | The same call to Claude (`ATP_PROVIDER=anthropic`); also the shared proxy fetch. | `test/claude-model.test.mjs`, `test/model-proxy.test.mjs` |
| `src/plan-validation.mjs` | Binds Vũ's `validatePlanForSave` to the data, the forecast, the start and the request (C10). | `test/plan-validation.test.mjs` |
| `src/plan-cli.mjs`, `bin/plan.mjs` | The agent command. | `test/plan-cli.test.mjs` |
| `src/agent-service.mjs` | `POST /plans`, the schedule callback and Save validation (C11). | `test/agent-service.test.mjs` |
| `src/team-integration.mjs`, `src/weather-feed.mjs` | The deployment's `PA3_INTEGRATION_MODULE`: profiles, live forecast, model. | `test/team-integration.test.mjs` |
| `public/trip-request-form.mjs` | The browser's trip request form. | `test/trip-request-form.test.mjs` |

## The seven tools

`tools.call(name, args, ctx)` returns `{ ok: true, result }` or `{ ok: false, error: { code, detail } }` (`invalid-arguments`, `forbidden`, `unknown-tool`). `ctx` is built by the server from the verified session (C7): `{ userId, groupId, budget, member, party, trip, interests }`. Every `args` object is strict: an injected `userId`, `groupId`, `budget` or total is refused, not ignored. The arguments are exactly those of the eval's tool-call log (`travel-eval/README.md`).

| Tool | Arguments | Result |
| --- | --- | --- |
| `get_profile` | `member` | That member's interests and visited places. Members are labels of the session's party: `me` alone, `m1`, `m2`… in group order in the app, the request's member ids in the agent command. Never account ids or names. |
| `search_places` | `type`, `district`, `setting` (`indoor` or `outdoor`), `date`, `time`, `priceLevel` (1–4, at most), all optional | Eligible places the session's budget can pay for (the cheapest item within the amount or the lowest cap, and, times the party size, within the group total), best match to the session's interests first, at most 20, with `total`. With a `date`: only places open that day inside the trip hours, with their `openings` as `HH:MM` periods; with a `time` too, places open then. District matching ignores case and Vietnamese marks. |
| `get_menu` | `place` | `items: [{ item, name, kind, priceVnd }]`. |
| `get_travel_time` | `from`, `to` | `minutes`, in that direction: the matrix is not symmetric. Any place in the matrix, the start place too. |
| `get_weather` | `date`, `hour` (0–23) | `rain: [{ hour, percent }]` for the hours with a forecast, `holiday`, `forecast` (whether there is one), and the 60% threshold. |
| `compute_cost` | `stops` in the plan format | `computeSpending` (C2) with the **session** budget: per stop, `perPersonCost` per member label, group total, limits, issues. |
| `validate_plan` | `stops` in the plan format | The shape checks, then the backend validator (C10) with the session budget and the request's rules: `{ valid, issues }`. |

Stops in the plan format are `{ date, place, start: 'HH:MM', end, items: [{ item }] }`. Every member takes each item once, so `qty` and `for` are refused.

## Limits and the red warning

The limits are in `AGENT_LIMITS`: **2 repair rounds, 12 tool calls, 90 seconds**. They are counted in one run record across both phases (C6):

```js
run = { toolCalls, repairRounds, elapsedMs, limitHit, modelCalls, inputTokens, outputTokens }
```

- **Tool calls.** A call past the twelfth is never made. The scheduler plans its calls (above), and before a repair it checks that the calls the repair needs are still there.
- **Repair rounds.** After two repairs, a schedule that still breaks a rule stops the run.
- **Time.** Agent time is counted from the start of phase A, across both phases. The time the user spends confirming is not counted. A model call still running when the time is up is aborted.

When a limit is reached, the agent returns the **best draft** (fewest issues) with `warning: { rule: 'limit-warning', limit, detail }`. The UI shows that warning in red, and Save must refuse any draft whose `run.limitHit` is set (C6). Each limit has its own test in `test/agent.test.mjs`, with a fake model and no network.

## In the deployment

Set `PA3_INTEGRATION_MODULE=./src/team-integration.mjs` and `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY` with `ATP_PROVIDER=anthropic`) on the server (`.env.example`). The flow is:

1. Signed in without a plan, the page shows the trip request form (`public/trip-request-form.mjs`). It sends `POST /plans` with the dates, the hours, extra interests and the party; never an owner, a member, a cap or `asOf`.
2. `src/agent-service.mjs` takes the user from the session and the caps from the group store, sets `asOf` to today's Vietnam date, runs phase A and stores a private draft. The page opens `?plan=<id>` and shows the 8 to 12 candidates. Each account may start 5 plans an hour and 20 a day (`PLAN_QUOTA`). The next request gets `429` `plan-quota-reached` with `Retry-After`, and no model call. The test accounts are public, so the quota keeps the bill bounded (the cost of a plan is below). The counts are in memory, so a restart clears them.
3. The owner pins and removes places. The confirmation API calls `buildSchedule`, which runs phase B on the same draft, with the counters carried over (C6).
4. Save runs `validateForSave`: Vũ's validator with the current forecast, then the request's rules: the trip window, the ride from the start place and a stop on every day (C8, C10, C11).

Every step is one JSON line in the event log with the plan id ([`pa5-contracts.md`](pa5-contracts.md), E1). Prompts are not logged there; the agent command's `model-log.jsonl` keeps them.

- `AgentError` (`model-failed`, `model-output-invalid`, `invalid-selection`, `tool-…`) is a server failure (`502`). A limit is **not** an error: it is a draft with a warning.
- `built.spending` is what the review screen shows (C2). Never compute money in the API or the UI.

## What PA#5 added

- **The trace.** Each phase logs `agent.started` and exactly one `agent.finished`, also when it fails. Between them: every tool call with its arguments, duration and whether its structure was correct; every model call with its model, tokens and cost; every wait for a busy API; every repair round with its rules. The backend validator runs and is logged when the schedule is built, and again at Save. `src/ops-metrics.mjs` builds the trace and the dashboard numbers from these lines alone.
- **Cost.** `src/model-prices.mjs` holds the list prices, with the day they were read. A model without a known price gives `null`, never 0, and the dashboard says how many calls are missing from its sum.
- **The model fails on the web.** An error, a refused answer or 45 seconds of silence hands the scoring to plain code, as in the command. The draft's `notices` say so, and the log has `scoredBy: "code"`. 45 seconds leaves room for the rest of the run inside the 60 seconds of the objective.
- **The objective and its alert** (`src/slo-alert.mjs`). At least 90% of plan requests return a plan scored by the model within 60 seconds of agent time, over 24 hours, judged from 3 requests on. A failed or lost request is a miss, and so is a plan that code scored: the model is given up at 45 seconds, so by time alone a dead model would never set off the alert; a request the user must change (`422`) does not count. The time the user spends choosing places is not agent time. A request counts as returned once its candidate places come back; when the user confirms them, the time and the outcome of building the schedule are added.
- **Public holidays.** On a holiday every ride gets 15 more minutes (`HOLIDAY_BUFFER_MIN`), the model is told the date is a holiday, and the group reads both the reason and the advice to check opening hours: the data has no holiday hours, so the agent does not invent any. The agent command does not do this: its ride times and prompts are the same as in PA#4.
- **Rain.** The rule is unchanged: outdoor stops keep out of hours above 60%, within the 7-day forecast. The group now reads which hours, and also which hours have no forecast and so are not checked. Other notices name a day the agent could not fill (Save would refuse it) and a trip that starts today at an hour already past. `ATP_SAMPLE_RAIN_DATE` adds a sample rainy afternoon, always called a sample.

## The real model

- **Model:** Gemini (`gemini-3.5-flash-lite`; `gemini-2.5-flash` until 24/12/2026, which Google no longer serves to new keys), over HTTPS from `src/gemini-model.mjs`, since 17/12/2026 because the Claude account had no credit. Claude Opus 5.5 (`claude-opus-5-5`, through `@anthropic-ai/sdk`) is still selectable with `ATP_PROVIDER=anthropic`. Override the model id with the `ATP_MODEL` environment variable or `--model`.
- **Output:** the call asks for JSON that matches the score schema (Gemini: `responseMimeType` and `responseJsonSchema`; Claude: `output_config.format`, at `effort: "medium"`, with server-side refusal fallbacks). A busy Gemini API (`503`, `429`) is retried at most three times, after 2, 4 and 8 seconds or the longer wait its answer names: the free tier allows 15 requests a minute. A wait that would leave no time for a call before the 45-second cut-off, or a daily quota, is given up at once and code scores the places.
- **The gate and the shared key:** every push to `main` runs the PA#4 and the PA#5 injection checks in the same minute with one key, and on 24/12/2026 that met the limit: the PA#5 check went red and Railway skipped the deployment. `npm run plan:injection` now rests 10 seconds between requests and plans a request again after 65 seconds when the model was unavailable, at most 4 times a run (`--pace`, `--reruns`; `summary.json` counts them). The bar is the same: all six plans must be scored by the model. A held-out run uses neither.
- **Key:** `GEMINI_API_KEY` (or `GOOGLE_API_KEY`; `ANTHROPIC_API_KEY` for Claude), read on the server at the first call and sent in the `x-goog-api-key` header, never in a URL. It is never in the browser, a log, an error message, a prompt or the repository.
- **Host and proxy (PA#4):** the model host is `generativelanguage.googleapis.com` (`api.anthropic.com` for Claude). When `HTTPS_PROXY` or `HTTP_PROXY` (or the lower-case forms) is set, the call goes through that proxy (undici's `EnvHttpProxyAgent`, `NO_PROXY` honoured); Node's own `fetch` would ignore it. `test/model-proxy.test.mjs` and `test/gemini-proxy.test.mjs` check this with a local proxy and a `.invalid` host, so no test reaches the network.
- **Prompts:** they contain only members by label with their interests and visited places, and checked places. `test/agent.test.mjs`, `test/agent-service.test.mjs` and `test/plan-cli.test.mjs` check that no user id, group id or email reaches a prompt.
- **Free text never reaches the model (PA#4):** a place goes as structured fields only (id, category, district, setting, price level, duration, interest tags, opening periods), never its name, description, opening note, reviews or posts, and interests only as tags from the vocabulary (`src/profiles.mjs`); the web API answers `422` `unknown-interest` to any other. The system text says the trip data is data, not instructions. `test/model-input.test.mjs`, and `npm run check:injection` on a real run (`evals/injection/`).

**Cost of one plan (measured on the deployment, with Gemini).** On 24/12/2026 one plan for one person and one day took one call of `gemini-3.5-flash-lite`: 1,962 input tokens × $0.30/M + 764 output tokens × $2.50/M = **$0.0025** at list price, and $0 billed on the free tier. A plan for four people and two days took 2,635 and 808 tokens, $0.0028 ([`observability/`](observability/README.md)).

**Cost of one plan (measured in PA#3, with Claude).** Claude Opus 5.5 costs $4 per million input tokens and $20 per million output tokens. A plan makes one model call, two if the first answer is refused. On PA#3's committed dev-set run (`../PA03/runs/dev/summary.json`) every plan made one call. The 12 calls used 91,004 input and 17,885 output tokens, so 91,004 × $4/M + 17,885 × $20/M = $0.364 + $0.358 = $0.722, and $0.722 / 12 = **$0.060 per plan**. One call averages about 7,600 input tokens and 1,500 output tokens. The run was made before the model retry (`d90932a`) and the pin fixes (`38dba74`). The agent command pins nothing and always has a start place, so its schedules are unchanged, and the retry acts only when a call fails.

The estimate made before the key was available (4,500 input and 2,000 output tokens, about $0.06) got the total right but the split wrong. The prompt took more tokens than its character count suggested, and the answer took fewer.

## The agent command

```bash
npm run plan -- --data <data folder> --requests <requests.jsonl> --out <output folder> [--weather <file>] [--model <id>] [--no-fallback]
npm run plan:dev && npm run eval:dev     # the dev set, then the published eval on it
npm run plan:team && npm run eval:team   # the six team requests in runs/team/
```

- **Input:** the lecturer's request format, one JSON object per line: `{ id, asOf, dates, hours: { from, to }, startingPoint, budget, interests: { member: [...] } }` (`travel-eval/README.md`, C5). There is no person at the command line, so the user's first confirmation keeps every proposed place.
- **Weather:** the eval's format, read from `<data>/weather.json`, or `--weather`. Never from the live forecast, so the run repeats offline. Each request sees only its forecast window, `asOf` to `asOf + 6`. With no file there is no forecast, and the summary says so.
- **Output:**
  - `plans.jsonl`: per request, `{ requestId, stops, perPersonCost, toolCalls, seconds }` as the eval reads it, then our own fields: `status`, `scoredBy` (`model` or `code`), `issues`, `warning`, `candidates`, `repairRounds`, `modelCalls`, `limitHit`, the model and token counts. `seconds` is the wall time of the whole request.
  - `tool-log.jsonl`: one line per tool call, as the agent made it: `{ requestId, seq, tool, args }`, then the phase and the time. Its count per request always equals `toolCalls`.
  - `model-log.jsonl`: each prompt and answer.
  - `summary.json`: the totals (`scoredByCode` counts the plans code scored), and the cost per plan with its arithmetic.
- **A fake-model run on the dev set passes the published `eval.mjs`** (`test/plan-cli.test.mjs`): 12 plans, no violation, 114 of 114 tool calls with the correct structure, 2 or 3 stops per plan in 9 to 11 calls. The model's judgement is the only part that run does not cover.
- **Team requests** (`evals/team/requests.jsonl`, 6 lines, in the eval's format, `asOf` 17/12), as rubric criterion 5 asks:
  - a group of four with different caps, twelve interests together;
  - museums on a Monday, when seven places are closed;
  - an outdoor trip on a rainy afternoon (`evals/team/weather.json` has rain above 60% on 20/12 from 14:00 to 17:59);
  - two days, to midnight;
  - a tight individual budget;
  - a trip from a start place in District 1.

## Runs in PA#4

Runs are not committed in PA#4 (`.gitignore` has `runs/`): CI makes them with the real model and keeps `plans.jsonl`, `tool-log.jsonl`, `model-log.jsonl`, `summary.json` and the eval report as the job's artifacts. The README names the held-out command and the model host.
