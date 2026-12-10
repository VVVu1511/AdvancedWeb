# Required fixes for Vũ's backend and Hùng Linh's PR #8

Written by Thái on 09/12/2026, together with the shared contracts in [`contracts.md`](contracts.md). Internal deadline for these fixes: **Sat 12/12/2026, 18:00**. Submission: Sun 13/12/2026, 22:00.

## Status on 10/12/2026, after PRs #8, #10 and #12

Thái rechecked every item against `main` at `e03094d` (PR #10 merged), with the full test suite and a browser run of request → candidates → pin and remove → schedule → edit → Save → second member.

| Item | Status |
| --- | --- |
| VU-1 to VU-8 | Done. The catalog and the validator use C1, C2, C4 and C9; the validator takes an individual or group budget and the forecast. |
| VU-9, LI-7 | Done. No test or module reads `data/dataset.json` any more. |
| VU-10 | Partly. The validator checks that the start place can reach the first stop, not the time needed to get there. Acceptable until `eval.mjs` says how a trip starts (C5). |
| VU-11 | Mostly done: categories, unset caps, persistence, OSRM credit and `backend-contract.md` are fixed. **Still open:** `catalog.search({ district: '1' })` also returns Quận 10 and Quận 11 (`src/catalog.mjs`, substring match). The agent's `search_places` is not affected, and no HTTP route calls `catalog.search` yet. |
| VU-12 | No longer needed. Contracts v3 (C10) uses the merged `validatePlanForSave` as it is, bound by `src/plan-validation.mjs`. |
| LI-1 to LI-4, LI-6, LI-9 to LI-12 | Done. One gap found today and fixed in Thái's agent PR: a run that stopped at the 90-second limit measured a few milliseconds over it and was refused with `502` (C6). |
| LI-5, LI-13 | Evidence only: Linh's `AI-LOG.md` entry and the required-check screenshot. |
| Part 3 | The agent service (`POST /plans`), the deployment integration, the trip request form and the seed profiles are in Thái's agent PR (C11). A search page and a page to set one's own cap have no owner yet; the seeded demo group already has every cap set. |

## Why these changes are needed

Vũ's backend (`catalog.mjs`, `plan-validator.mjs`, `groups.mjs`, `final-save-api.mjs`) and Linh's confirmation flow (PR #8, branch `PA03`) were written and tested against our own fallback file, `data/dataset.json` (`team-fallback-2026-12-07`, four places). That was the right call at the time: the product owners had not published their data yet.

They have now. The export the product owners posted in the class Facebook group (`atp-data-export/`, checked 24/11/2026, export dated 03/12/2026) is what the rubric, the lecturer's evaluator and the demo will use. It differs from our fallback in ways the current code cannot handle:

- **Different format.** Three files (`places.json`, `menu_items.json`, `travel_time_matrix.json`) with snake_case fields, not one `dataset.json` with `version`, `hours`, `menu` and `travelMinutes`.
- **A money rule we did not know.** The README says a stop costs the sum of the chosen menu items, and that `ticket_price_vnd` must never be added, because the ticket is already a menu item.
- **Local time.** Opening hours are Vietnam time (UTC+7), and some closing times are past 24:00.
- **Several items per stop.** A visit is a ticket plus food or drinks, so a stop needs `itemIds`, not one `itemId`.
- **An asymmetric travel matrix** and old district names.

Nothing below is a criticism of the work: the tests pass and the structure is sound. The code simply predates the data. The lecturer's `travel-eval` package (`eval.mjs`, its README and the dev set) is **still not published**. These fixes do not wait for it: they follow the rubric, the brief and the product owners' README, which are fixed. When `eval.mjs` arrives, Thái adapts its formats in the shared modules only (see `contracts.md`, C5). Your code will not need to be rewritten.

## How to apply them

1. Read [`contracts.md`](contracts.md). Each fix below says which shared module replaces your own logic. Call the module; do not copy its code.
2. Write the failing test first and commit it, then the fix, one part per commit, as in PA#2.
3. Bring the shared modules in by **merging** `main` (after Thái's PR is merged) into your branch. Do not rebase or force-push: the rubric reads our history.
4. Do not loosen a test just to make it pass. If a test you wrote used a UTC timestamp or the fallback data, change it to the product owners' data or to `test/fixtures/atp-mini/`, and say why in the commit message.
5. If a contract looks wrong, tell Thái with the failing case. Contracts change only by a PR that edits `contracts.md`, the module and its test together.

Priorities: **P0** can make a rubric criterion score zero, **P1** is wrong on the published data, **P2** is quality or evidence.

---

## Part 1 — Vũ

### VU-1 (P0). The backend cannot load the product owners' data

- **Problem.** `loadDataset(filePath)` (`src/catalog.mjs:35`) reads one JSON file and requires `version`, `places[].hours`, `places[].menu` and `travelMinutes`. Pointed at `atp-data-export/` it fails with `EISDIR`; pointed at `places.json` it fails the version check. Even with the fields renamed, 0 of 150 places are eligible, because menus live in a separate file.
- **Why it matters.** Criteria 1 and 5: every tool and the validator must use the published data, unchanged.
- **Fix.** Replace the catalog's data source with `loadPlaceData('atp-data-export')` from `src/place-data.mjs` (C1). Keep your `search`, `detail` and `menu` functions if you like, but build them on `data.places`, `data.menuOf`, `data.isEligible` and `data.travelMinutes`. Keep the published snake_case field names.
- **Tests.** Search and detail on the real data (150 eligible places); a test that `catalog.travelMinutes('p001','p002')` is 8 and the reverse is 9.

### VU-2 (P0). Opening hours are read in UTC

- **Problem.** `minuteOfDay` and `weekday` (`src/catalog.mjs:3–11`) and `fitsOpeningHours` (`src/plan-validator.mjs:25–29`) use `getUTCHours`/`getUTCDay`. The product owners' hours are Vietnam time.
- **Evidence.** For Friday 11/12/2026 at 09:00 (+07:00), 101 of the 143 places whose hours end by midnight are open; the current code says 9. At 23:00 it says 135, and the right answer is 14. The War Remnants Museum (p001) is refused at 09:00 and accepted at 19:00, after it has closed.
- **Why it matters.** Criterion 3 (opening-hours rule) and criterion 2 (the agent plans with a wrong `search_places`).
- **Fix.** Use `isOpenAt` and `isOpenThroughout` from `src/vn-time.mjs` (C4). Delete the UTC helpers.
- **Tests.** Your existing timestamps such as `…T09:00:00Z` mean 16:00 in Vietnam. Rewrite them with `+07:00` and say in the commit message that the old tests assumed UTC.

### VU-3 (P1). Periods past midnight make seven places ineligible

- **Problem.** `hasUsableOpeningHours` refuses a closing time past 24:00. p053, p098, p099 and p144–p147 (a cinema, two street-food spots and four nightlife places, such as Bùi Viện walking street) are dropped. A stop at Bùi Viện (p144) at 23:00 is refused with rule `schema`.
- **Fix.** `hasOpeningPeriods` and `isOpenThroughout` in C4 handle `"26:00"` as 02:00 the next day.
- **Tests.** p144 (Saturday `19:00–26:00`) is open at 01:30 on Sunday 13/12/2026; a visit on Saturday from 23:30 to 00:30 fits.

### VU-4 (P0). The ticket is counted twice

- **Problem.** `stopCost(place, item)` (`src/plan-validator.mjs:23`) returns `place.ticketPriceVnd + item.priceVnd`.
- **Evidence.** At p001, choosing the adult ticket item `p001-m1` (60,000 VND) costs 120,000. A 100,000 VND budget is refused although the visit costs 60,000. 32 of 150 places are affected; the worst is p065, overcharged by 1,600,000 VND per person.
- **Why it matters.** Criterion 3 (spending rule) and criterion 4 (group caps): plans are refused for money they do not spend.
- **Fix.** Call `computeSpending({ stops, data, budget })` from `src/spending.mjs` (C2) and push its `issues` into the validator's result. Remove `stopCost`.
- **Tests.** p001 with `p001-m1` costs 60,000; a budget of 60,000 passes.

### VU-5 (P0). A stop can hold only one item

- **Problem.** The validator reads `stop.itemId` (`src/plan-validator.mjs:48`). A plan with `itemIds` is refused, so a museum ticket plus a coffee cannot be planned.
- **Fix.** Run `validatePlanShape(plan)` from `src/plan-schema.mjs` (C3) first, and return its issues. Then use `stop.itemIds`. Spending comes from C2, which already handles several items.
- **Tests.** A stop with two items passes; a stop with `itemId` is refused with rule `schema` and the hint to use `itemIds`.

### VU-6 (P1). Rain is checked only at the exact start time

- **Problem.** `weatherAt(isoTime)` (`src/catalog.mjs:64`) needs an entry at that exact instant, and the validator checks only `stop.startAt` (`src/plan-validator.mjs:54`). A visit from 09:15, or from 08:30 to 09:45 with 90% rain at 09:00, passes.
- **Fix.** Build a weather table with `createWeatherTable` and call `rainIssues({ stops, data, weather })` from `src/weather.mjs` (C9). It reads every hour the visit touches and reports visits without a forecast.
- **Tests.** 08:30–09:45 at an outdoor place with 0.9 at 09:00 is refused with rule `rain`; an indoor place is not.

### VU-7 (P1). No weather or holiday source

- **Problem.** Weather comes only from the fallback file. The published export has no weather (its README points to Open-Meteo), and there is no holiday data.
- **Fix.** Write an Open-Meteo adapter for Ho Chi Minh City that returns hourly `{ hour, rainProbability }` (divide the percent by 100) and feeds `createWeatherTable`. Add the 2026 Vietnamese public holidays to the same table. The `get_weather` tool reads the table. Tests use a recorded response; no network in unit tests.
- **Tests.** The adapter turns a recorded Open-Meteo response into the right table; a failed fetch gives an empty table (all visits "unknown"), not a crash.

### VU-8 (P1). Individual budgets are refused

- **Problem.** `validatePlanForSave` (`src/plan-validator.mjs:67`) requires a group with members and a total. A trip for one person fails with `spending`.
- **Fix.** Pass a C2 budget to the validator: `{ kind: 'individual', amountVnd }` or `{ kind: 'group', totalVnd, memberCapsVnd }`. Build the group budget from `GroupStore` (VU-11).
- **Tests.** An individual plan within its budget is accepted.

### VU-9 (P1). The tests depend on the fallback dataset

- **Problem.** `catalog.test.mjs` and `final-save-validation.test.mjs` use `data/dataset.json`, which is not the data the product is graded on.
- **Fix.** Use `test/fixtures/atp-mini/` (same format as the published data) for edge cases, and the published data for at least one real case per rule. Keep `data/dataset.json` only if something still needs it, and say so in `README.md`.

### VU-10 (P1). Travel time from the starting point

- **Problem.** The validator checks travel only between stops. The matrix covers the 150 places, not a hotel or a home address.
- **Fix.** For now the trip request may name a start place (`start.placeId`, C8); the first stop must leave enough time from it. How the lecturer's evaluator gives the start point is one of the things waiting for `eval.mjs` (C5): do not invent coordinates or an extra matrix. Always use `travelMinutes(from, to)` in that direction (the matrix is asymmetric).

### VU-12 (P0). Export the validator entry point the agent calls

- **Problem.** The agent's `validate_plan` tool and the agent command (`bin/plan.mjs`) need the same validator as Save, through one function. Today `validatePlanForSave` takes the old catalog and a group object.
- **Fix.** Export `createPlanValidator({ data, weather })` returning `validatePlan({ plan, budget, userId, groupId }) → issues[]`, as in `contracts.md`, C10. Build it from VU-1 to VU-8; keep `validatePlanForSave` as a thin wrapper for Save.
- **Why it matters.** Until it exists, the agent command stops with a message and the team's real run (criterion 5) cannot be made.
- **Tests.** One test per rule through `createPlanValidator`, on the published data or `test/fixtures/atp-mini/`.

### VU-11 (P2). Smaller items

- **District filter.** `search({ district })` compares the exact string (`src/catalog.mjs:49`). `"1"` finds nothing; the data says `"Quận 1"`, and Thủ Đức is spelled three ways. Match on a normalised form and list the published district names in the UI.
- **Category names.** Use the published values (`park_nature`, `museum`, `cafe`, …) in `search_places`.
- **Default cap.** A member who joins gets the group total as a personal cap (`src/groups.mjs:28`). Leave the cap unset until the member sets it, and ask for it before the plan is built.
- **Persistence.** `GroupStore` lives in memory; groups disappear on restart. Use the same store as Linh (LI-11).
- **Credits.** `docs/data-credits.md` must also credit OSRM (the source of the travel matrix, per the product owners' README) and keep Open-Meteo (CC BY 4.0) and OpenStreetMap.
- **Docs.** Update `docs/backend-contract.md` to point at `contracts.md` instead of `dataset.json`.

---

## Part 2 — Hùng Linh, PR #8

### LI-1 (P0). The phase B limit warning is lost, and a warning draft can be shared

- **Problem.** The confirmation handler stores what `buildSchedule` returns as the schedule (`src/confirmation-api.mjs:174`) but never reads a warning from it. `draft.warning` is set only in phase A. If the agent hits a limit while building the schedule, the draft looks clean, no red warning is shown and Save returns `201`.
- **Why it matters.** The brief says a run that hits a limit returns its best draft with a red warning, and that draft cannot be shared. This can cost criteria 2, 3 and 4.
- **Fix.** Follow C6 and [`agent.md`](agent.md): `proposeCandidates` and `buildSchedule` return `run` and `warning`; store `draft.run` (and `memo`) on the server, carried across both phases; show the red warning whenever `draft.run.limitHit` is set; Save refuses it with `409` and rule `limit-warning`.
- **Tests.** A phase B build that returns `run.limitHit: 'tool-calls'` shows the warning and Save returns `409`.

### LI-2 (P0). Edits and Save do not re-check pins and removals

- **Problem.** `scheduleHonorsSelection` runs only on the generated schedule (`:166`). `PUT /plans/{id}/schedule` (`:181–194`) stores any body, and Save (`:218–221`) validates and shares the request body without checking `draft.selection`.
- **Evidence.** Remove p5 in phase A, then Save a body containing p5: `201`, and other members see p5.
- **Fix.** Run `validatePlanShape` (C3) and the selection check on every `PUT` and on Save, against `draft.selection`, and refuse with `422`, rule `selection`.
- **Tests.** Save with a removed place → `422 selection`; Save without a pinned place → `422 selection`; nothing is shared.

### LI-3 (P0). Per-person spending counts the ticket twice

- **Problem.** `calculatePerPersonSpending` (`src/confirmation-api.mjs:69–79`) adds `place.ticketPriceVnd + item.priceVnd` (line 76). The review screen shows 120,000 VND for the p001 ticket, which costs 60,000.
- **Fix.** Delete the function and show `computeSpending(...).perPersonVnd` and `perStop` from C2. Show the group total and the limits too.

### LI-4 (P0). One item per stop in the contract and the UI

- **Problem.** `docs/confirmation-contract.md`, `calculatePerPersonSpending` (`:74`) and `public/app.js:74,87` use a single `itemId`.
- **Fix.** Use `itemIds` (C3) everywhere. In the UI, choose items from the place's menu with a checkbox list that shows the price, not a free-text id (see LI-10).

### LI-5 (P1). Commit history and self-assessment

- **Problem.** `be12f81`, `7c5b35d` and `9b41e94` all have the same timestamp, 08/12/2026 23:16:07, which looks like one change split after the fact. `SELF_ASSESSMENT_REPORT.md` gives 5/5 on criteria the PR cannot meet yet (LI-1 to LI-4).
- **Fix.** Do **not** rewrite history or force-push. Explain the identical timestamps in `AI-LOG.md` if there is a reason, and from now on commit each test and each fix as you write them. Lower the self-assessment until the fixes are in, and cite tests as evidence.

### LI-6 (P1). Individual trips

- **Problem.** The flow assumes a group (`groups.view(draft.groupId, …)` before validation).
- **Fix.** Support an individual budget (C2, C8). The group comes from the route, never from the body (C7).

### LI-7 (P1). Tests use the fallback dataset

- **Fix.** As VU-9: `test/fixtures/atp-mini/` or the published data, with the `+07:00` times from C4.

### LI-8 (P2). Credits

- **Fix.** The credits shown in the UI must add OSRM, as in VU-11.

### LI-9 (P1). Times are shown and read in the browser's time zone

- **Problem.** `public/app.js:60–68` converts with `getTimezoneOffset()` and `toISOString()`, so a browser outside Vietnam shows and saves the wrong hours, and saved times end in `Z`.
- **Fix.** Always show and read Vietnam time, and send `+07:00` instants. `toVietnamLocal` (C4) gives the date and minute for display.

### LI-10 (P2). Raw id inputs

- **Problem.** Members type place and item ids by hand.
- **Fix.** Pick places from the candidates and items from the place's menu (`data.menuOf`), with names and prices. This also prevents most `place-or-item-exists` errors.

### LI-11 (P1). Persistence

- **Problem.** `JsonMapStore` rewrites one JSON file. It is safe only with one server process and a persistent disk.
- **Fix.** Document that the deployment runs one instance with a persistent volume, or switch to a small database. Use the same store for groups (VU-11).

### LI-12 (P1). A pin that cannot fit returns 502

- **Problem.** If the agent cannot keep every pin, the API answers `502 agent-selection-violation` (`:166–167`).
- **Fix.** Follow C6: pins are always kept by the planner; when a pin truly cannot fit (closed that day, over budget), return `422` with rule `selection` and a message the user can act on. `502` is for real server failures.

### LI-13 (P2). Required check

- **Problem.** `.github/workflows/pa03-quality-gate.yml` runs, but nothing shows it is a required status check on `main`.
- **Fix.** Ask Vũ (repository owner) to make it required, and keep a screenshot as evidence for the report.

### What is already good in PR #8

- 43 tests pass, and tests were committed before the code they cover.
- Members get `404` for a draft before Save; Save is idempotent.
- Copilot's review comments were addressed in `8ce5112`.
- The two-step confirmation (candidates, then schedule) matches the brief.

---

## Part 3 — Work nobody owns yet

| Work | Suggested owner |
| --- | --- |
| Sign-up, login and sessions (`authenticate`, C7) | Linh |
| `server.mjs` that wires every API, and deployment | Linh |
| Search, place detail and group pages (HTTP and UI) | Vũ |
| Seed profiles for the demo and for `get_profile` | Thái |
| The agent loop, the seven tools, the CLI and `eval.mjs` alignment (C5, C6) | Thái: done except the real run and `eval.mjs` ([`agent.md`](agent.md)) |

## Order

1. LI-1, LI-2 (sharing safety).
2. VU-1, VU-2, VU-3 (data and time), then VU-12 so the agent's real run can start.
3. VU-4, VU-5, then LI-3, LI-4 (money and items, on C2 and C3).
4. VU-6, VU-7, VU-8, LI-6 (weather and budgets).
5. Everything else.

When `eval.mjs` is published, Thái updates the shared modules and `contracts.md` (C5) and tells the group what changed.
