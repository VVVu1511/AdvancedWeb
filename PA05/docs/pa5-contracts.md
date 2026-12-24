# PA#5 contracts between the three workstreams

These seams already work on branch `PA05` (`test/pa5-foundation.test.mjs`), so nobody waits for another member's code. Change one only after telling the other two. The PA#3 and PA#4 contracts in [`contracts.md`](contracts.md) still hold.

## E1. The event log (`src/event-log.mjs`)

`events.emit(event, { id, level?, ...fields })` writes one JSON line to standard output and to `/data/events.jsonl`: `time` (UTC), `level`, `service`, `event`, `id`, then the fields. `id` is always the run id, which is also the plan id. `events.query({ id?, event?, since? })` reads the lines back, also after a restart.

`emit` never throws, and drops the keys `email`, `name`, `password`, `prompt`, `system`, `cookie`, `authorization`, `apikey` and `token` at any depth. It checks keys, not values, so never put a person's name, an email or a user id inside another field.

The emitter owns the event. The reader builds against this table with made-up lines in its tests.

| Event | Emitted by | Fields besides `id` | Status |
|---|---|---|---|
| `run.opened` | `POST /runs` | `mode`, `requestRef` | works |
| `agent.started` | agent service | `phase` (`candidates`, `schedule`) | works |
| `agent.tool` | agent | `seq`, `phase`, `tool`, `args`, `ok`, `error?`, `elapsedMs` (since the run began), `durationMs` | works |
| `agent.model` | agent | `phase`, `task`, `model`, `usage: { inputTokens, outputTokens }`, `costUsd` (list price; `null` when the price is not known), `error?`, `errorKind?` (`timeout`, `api`), `elapsedMs`, `durationMs` | works |
| `agent.model-retry` | agent, when the model API is busy | `phase`, `status`, `waitMs`, `elapsedMs` | works |
| `agent.repair` | agent | `phase`, `round`, `rules`, `droppedStops`, `elapsedMs`, `durationMs` | works |
| `agent.finished` | agent service, once for each phase | `phase`, `outcome` (`ok`, `limit`, `refused`, `error`), `toolCalls`, `repairRounds`, `elapsedMs`, `durationMs`, `limitHit`, `scoredBy?` (`model`, `code`), `code?` | works |
| `validator.final` | agent service, when the schedule is built and at Save | `stage` (`schedule`, `save`), `ok`, `rules`, `issues`, `durationMs` | works |
| `candidates.confirmed` | confirmation API | `pinned`, `removed` (counts) | Linh |
| `plan.edited` | confirmation API | `version`, `edits` (stops added, removed or changed) | Linh |
| `plan.save-refused` | confirmation API, on every refused Save | `mode`, `status`, `rule` | Linh |
| `plan.saved` | confirmation API | `mode`, `version`, `edits` (total before this Save), `sinceOpenedMs` | Linh |
| `plan.conflict` | confirmation API | `baseVersion`, `currentVersion` | Linh |
| `problem.reported`, `problem.updated` | reports | `reportId`, then `kind`, `stopIndex`, `placeId`, or `status` | works |
| `companion.model` | companions; `id` is its own, not a run id | `model`, `usage`, `costUsd`, `durationMs`, `people` (count), `error?`, `errorKind?` | works |
| `companion.reported` | companions; `id` is the report's | `reason` | works |
| `server.error` | the server, when a request crashes with 500 | `method`, `path`, `error`, `at` | works; `id` is `null` |
| `alert.fired`, `alert.resolved` | alert; `id` is the run that tipped it | `slo`, `value`, `target`, `withinMs`, `runs` | works |
| `alert.sent` | alert, after the webhook answered | `delivered`, `status?`, `reason?` | works |

`GET /ops/events?id=&event=&since=` answers the raw lines as JSON to an `admin` account (works); `since` is any ISO time, also with `+07:00`. `/ops.html` shows the same lines with the trace, and the dashboard. `GET /ops/runs/:id` is also open to whoever may see that plan.

The dashboard counts a refused Save once for each plan and rule, from `validator.final` or `plan.save-refused`, whichever has more lines, so Linh's event adds the refusals made before the validator and never counts one twice. Only the validator's own rules count: a Save refused for `authorization` or `phase` broke none. A refused edit of a saved plan is added, from `validator.final`.

## E2. One id from opening to Save (`src/run-registry.mjs`)

The page calls `POST /runs { mode: 'agent' | 'manual', requestRef? }` when the user **opens** a request and gets `{ runId, openedAt }`. Then:

- agent mode sends `runId` in the body of `POST /plans`, and the plan takes that id (works);
- manual mode creates its draft with that id after `runs.usable(runId, userId, 'manual')` (Linh).

A request that failed may be sent again with the same `runId`, so its time still counts from the opening. `requestRef` is a short id such as `r01`.

**Plan time** in criterion 4 is `plan.saved.time − run.opened.time` of one id. **Plan time** in the dashboard (p50, p90) is the agent's own time, `agent.finished.elapsedMs`.

## E3. A feature is one file (`src/feature-registry.mjs`)

Every `src/features/*.mjs` exports `prefix` and `createFeature(context)`, which returns `{ handle(request) }`. The server finds it by itself; do not edit `application.mjs` or `server.mjs` to add a route.

- `context`: `{ data, groups, drafts, sharedPlans, profiles, runs, events, store, users, env, now }`. `store('posts')` is a persistent map in `/data/posts.json`. `users` is `[{ userId, role }]`.
- `request`: `{ method, path, query, headers, userId, role, body }`. `userId` is `null` when signed out. Identity and role come only from here, never from the body.
- Return a response `{ status, headers, body }`, or `null` for 404.

| Prefix | Owner |
|---|---|
| `/profile`, `/my-places`, `/reviews`, `/posts` | Vũ |
| `/ops`, `/reports`, `/companions` (work) | Thái |
| `/runs` (works), `/version`, `/manual-plans` | Linh |

## E4. A page is one file (`src/web-app.mjs`)

Every html, js, mjs, css, json, svg, png, jpg and webp file in `public/`, subfolders too, is served at its path. To be in the menu, a page has `<meta name="atp-nav" content="30:My places">` (order, label) and loads `/nav.mjs`. `/page-session.mjs` gives a page the sign-in form, the header and small helpers; its first comment shows how. Put styles of a new page in its own css file, not in `styles.css`. Images may also come from `tile.openstreetmap.org`; the content security policy blocks every other outside host.

## E5. Accounts, roles and profiles

- Roles: `member`, `business`, `admin`. `GET /session` answers `{ userId }`, plus `role` when it is not `member`.
- `config/test-accounts.json` holds local accounts only: its passwords are public. In production the business and admin accounts of this file are left out; the deployment's own accounts come from the environment (E8).
- `profiles.get(userId)` and `profiles.set(userId, { interests?, visitedPlaceIds? })`. The agent reads the same store, so a profile change or a check-in reaches the next plan. Interests are tags from the vocabulary only.

## E6. Links between pages

- A schedule row links to `/report.html?plan=<plan id>&stop=<index from 0>&place=<place id>`. Linh renders the link; Thái's page works from the address alone.
- A place id links to `/place.html?id=<place id>`.
- A run links to `/ops.html?id=<plan id>`.

## E7. What the agent tells the group: `notices`

`draft.notices` is a list of plain sentences in English, about a public holiday, likely rain, or a plan that code scored because the model failed. The agent service fills it in `agent-service.mjs`: on the draft in phase A, and in the result of `buildSchedule` (`{ schedule, run, notices }`), which replaces the first list. The confirmation API already returns `notices` with the candidates, the schedule and the saved plan, and `app.js` already shows them, so neither file needs a change for this. Never put text written by a user in a notice.

## E8. Environment variables

The owner sets the variable on Railway and removes it when it is no longer needed. Tell the others first: a change restarts the server and signs everyone out.

| Variable | Owner | Meaning |
|---|---|---|
| `ATP_ACCOUNTS_JSON` | Linh | The deployment's accounts as JSON text. `ATP_ACCOUNTS_FILE` (a path) also works. |
| `ATP_COMMIT` | Linh | The commit hash that `/version` shows; the deploy script sets it. |
| `GEMINI_API_KEY`, `ATP_MODEL` | Linh | As in PA#4. |
| `PA3_WEATHER_FILE` | Thái | A fixed forecast, used instead of the live one until its last hour has passed. |
| `ATP_PLAN_QUOTA` | Thái | Plans one account may start, `"<per hour>,<per day>"`; default `5,20` (works). |
| `ATP_ALERT_WEBHOOK` | Thái | Where the alert is sent: a Discord webhook address. It is a secret and never logged. |
| `ATP_SLO_SECONDS` | Thái | Lowers the 60 seconds of the objective for a rehearsal of the alert. Remove it afterwards. |
| `ATP_SAMPLE_RAIN_DATE` | Thái | `YYYY-MM-DD`: a sample rainy afternoon, 12:00 to 19:00, on that date. The page calls it a sample. |
| `ATP_MODEL_CAP_USD` | Thái | The month's spending cap the dashboard compares with; default 5. It is shown, not enforced: the plan quota bounds the spending. |
| `ATP_MODEL_FREE_TIER` | Thái | `1` when the key is on the free tier, so the dashboard says that $0 is billed. |

To run the server without a model key, leave `PA3_INTEGRATION_MODULE` unset: every page and feature works except planning with the agent.

## E9. State on `/data`

A release reads what the one before it wrote, and the other way round, because going back to the previous release keeps `/data`. Add fields and treat a missing one as absent; never rename or remove one. Do not go back to PA04 once a fifth member has joined the demo group: that code then refuses to start.
