# Shared contracts (Part C)

Owner: Thái. Status: v5, 11/12/2026. Applies to every PA#3 module written by Vũ, Hùng Linh and Thái.

These contracts sit between the product owners' published data and everything the team builds on it: the seven model tools, the backend validator, the confirmation and Save flow, the CLI and the UI. Each contract has one module and one test file. Code elsewhere calls the module and never repeats its logic, so the validator, the `compute_cost` tool and the review screen cannot disagree.

The lecturer's `travel-eval` package (`eval.mjs`, its format README and the dev set, version of 10/12/2026) is in `travel-eval/` byte for byte. Section C5 is the adapter between its formats and ours. Everything else is fixed by the rubric, the brief and the product owners' README.

| Id | Contract | Module | Test |
| --- | --- | --- | --- |
| C0 | Governance: versioning and change protocol | this file | — |
| C1 | Published data, byte for byte, behind one adapter | `src/place-data.mjs` | `test/published-data.test.mjs`, `test/place-data.test.mjs` |
| C2 | Money: one spending calculation | `src/spending.mjs` | `test/spending.test.mjs` |
| C3 | Schedule shape and rule names | `src/plan-schema.mjs` | `test/plan-schema.test.mjs` |
| C4 | Time: Vietnam local time and opening hours | `src/vn-time.mjs` | `test/vn-time.test.mjs` |
| C5 | The lecturer's eval formats: requests, plans, tool log, weather | `src/eval-format.mjs`, used by `src/plan-cli.mjs` and `src/agent-tools.mjs` | `test/eval-format.test.mjs`, `test/plan-cli.test.mjs`, `test/agent-tools.test.mjs` |
| C6 | Agent run accounting and limit warnings | `src/agent.mjs`; stored by `src/confirmation-api.mjs` | `test/agent.test.mjs`, `test/candidate-confirmation.test.mjs` |
| C7 | Identity from the session | contract only (Linh) | to be written by the implementer |
| C8 | Trip request | `src/trip-request.mjs` | `test/trip-request.test.mjs` |
| C9 | Weather, holidays and the rain rule | `src/weather.mjs` | `test/weather.test.mjs` |
| C10 | The backend validator's entry point | `src/plan-validator.mjs` (Vũ), bound by `src/plan-validation.mjs` | `test/final-save-validation.test.mjs`, `test/plan-validation.test.mjs` |
| C11 | The agent service: `POST /plans` and the schedule callback | `src/agent-service.mjs`, `src/team-integration.mjs` | `test/agent-service.test.mjs`, `test/team-integration.test.mjs` |

Run all of them with `cd PA03 && node --test`. None needs a network, a model key or an installed dependency.

## C0. Governance

- A contract changes only by a pull request that edits this file, the module and its test together, with the test commit first. The version number at the top goes up by one, and the change is listed under "Change log" at the end of this file.
- Nobody loosens a contract test to make their own code pass. If a test looks wrong, open an issue or ask in the group with the failing case.
- External formats (product owners' data, Open-Meteo, the lecturer's eval files, model output) are read only through an adapter in this list. When a format changes, the adapter changes; callers do not.
- Part C adds files only. It does not edit `plan-validator.mjs`, `catalog.mjs`, `confirmation-api.mjs` or other files owned by Vũ or Linh. Moving those files onto these contracts is their work, described in `docs/required-fixes-vu-linh.md`.

## C1. Published data

The product owners' data (checked 24/11/2026) lives in `shared-data/` exactly as published in `data/` of their repository at commit `50d277c`, the version the dev set names: `README.md`, `places.json`, `menu_items.json`, `travel_time_matrix.json`. `shared-data/weather.json` is a byte-for-byte copy of `travel-eval/dev-set/weather.json`, so the data folder holds the weather the agent command reads. `.gitattributes` marks `shared-data/` and `travel-eval/` `-text`, so Git never converts them, and `test/published-data.test.mjs` checks the SHA-256 hash of every file in both. Rubric criterion 5 requires them to be byte-for-byte identical. Never edit, reformat or re-save them. `eval.mjs --check-data` on `shared-data/`: 150 places, 150 can be candidates, 0 warnings.

The earlier `atp-data-export/` copy is removed: `eval.mjs` refuses it (no `checked_at`), and its hours, menus, prices and travel times are the same as in `shared-data/`.

`loadPlaceData(directory)` reads the three JSON files and returns a frozen object:

| Member | Meaning |
| --- | --- |
| `places` | All places, as published (snake_case fields). |
| `place(id)` | One place, or `null`. |
| `menuOf(id)` | That place's menu items, as published. |
| `item(itemId)` | One menu item (`item_id`, `place_id`, `kind`, `price_vnd`, …), or `null`. |
| `isEligible(id)` / `eligiblePlaces()` | A place may be searched, proposed or scheduled only if it has opening periods on all seven days' keys, an integer `ticket_price_vnd` ≥ 0 and at least one menu item. All 150 published places are eligible. |
| `travelMinutes(from, to)` | Motorbike minutes from the matrix, **in that direction**. The matrix is not symmetric (`p001 → p002` is 8, `p002 → p001` is 9). Never look up the reverse direction. |

The loader refuses broken data (duplicate ids, unknown places in menus, non-integer prices, a matrix that does not cover every place) with a `PlaceDataError`, so a bad file fails at start-up, not in the middle of a plan.

Field names stay as published. Do not convert them to camelCase at load time; convert only at an HTTP or UI boundary if needed. Districts are published under their old names ("Quận 1", "Thủ Đức" spelled three ways); a district filter must match on the published value or a normalised form, never on a bare number like `"1"`.

`data/dataset.json` (`team-fallback-2026-12-07`) is no longer the data source. Tests may keep small fixtures, but in the product owners' format: see `test/fixtures/atp-mini/`.

## C2. Money

The product owners' README, "Lưu ý khi tính tiền": a stop costs the sum of the menu items chosen there. The entrance ticket is already a menu item, so `ticket_price_vnd` is **never** added. Adding it counts the ticket twice. In the published data, 32 places would be overcharged that way, by up to 1,600,000 VND per person (p065).

```js
computeSpending({ stops, data, budget }) → {
  perStop: [{ placeId, itemIds, perPersonVnd | null }],
  perPersonVnd | null, partySize, groupTotalVnd | null,
  perPersonLimitVnd, groupTotalLimitVnd,
  issues: [{ rule: 'place-or-item-exists', stopIndex, detail } | { rule: 'spending', detail }]
}
validateBudget(budget) → { ok, issues }
```

- `itemIds` are what each member takes at that stop. Spending per person is the same for every member; the group spends it times the party size.
- Budgets are `{ kind: 'individual', amountVnd }` (one person) or `{ kind: 'group', totalVnd, memberCapsVnd: [cap, …] }`. Each member must stay within the **lowest** cap and the group within `totalVnd` (rubric criterion 4). Budgets carry amounts only: no names, emails or user ids.
- An item must belong to the stop's own place. A free item from another place cannot replace a ticket.
- If any stop has an unknown place or item, no total is reported (`null`): an incomplete total is never shown as a price.
- The validator's spending rule, the `compute_cost` tool, the scheduler's money check (`tools.spendingOf`) and every per-person figure in the UI call this function. Nothing else adds up money.
- `eval.mjs` reads the product owners' data the same way: the cost of a stop is the menu items chosen, the ticket being a menu item, and every member stays within the lowest cap set in the group.

## C3. Schedule shape and rule names

```js
{ stops: [{ placeId, itemIds: [itemId, …], startAt, endAt }] }
```

- `itemIds` is a list of 1 to 8 distinct ids. A single `itemId` field is refused with a hint to use `itemIds`.
- `startAt` and `endAt` are ISO 8601 instants **with an offset** (`+07:00` or `Z`). `endAt` is after `startAt`; each stop starts after the previous one.
- The shape is strict: any other field, at the top level or in a stop, is an error. Totals, user ids or notes written by the model are never carried along.
- Limits: 30 stops, 8 items per stop, ids of at most 64 characters.

`validatePlanShape(plan)` returns `{ ok, issues: [{ rule: 'schema', path, detail }] }`. Run it on the model's output before validation, on every manual edit (`PUT /plans/{id}/schedule`) and on the exact body of Save.

Rule names, exported as `RULES`, are shared by the validator, the API's problem details and the logs:

| Name | Meaning |
| --- | --- |
| `place-or-item-exists` | A place or menu item is unknown, ineligible, or the item is not on that place's menu. |
| `opening-hours` | A visit is not entirely within one opening period. |
| `travel-gap` | The gap between two stops is shorter than the matrix's motorbike time. |
| `spending` | Over the individual budget, the lowest member cap or the group total. |
| `rain` | An outdoor stop in an hour with rain probability above 60%. |
| `schema` | The schedule or request has the wrong shape. |
| `selection` | A pin is missing or a removed place came back. |
| `trip-window` | A stop is not inside one requested day, between its day start and day end (C8). |
| `empty-day` | A requested date has no stop (C8). |
| `limit-warning` | The run hit a limit; the draft cannot be shared. |

## C4. Time

All opening hours are local Vietnam time (UTC+7, no daylight saving). A closing time past 24:00 belongs to the day the period starts: Saturday `[["19:00","26:00"]]` closes at 02:00 on Sunday. Seven published places use such periods (p053, p098, p099, p144–p147).

| Function | Meaning |
| --- | --- |
| `parseInstant(iso)` | Milliseconds, or `null`. An offset is required, and the calendar date must exist. |
| `toVietnamLocal(iso)` | `{ date, weekday, minuteOfDay }` in Vietnam time, whatever the input offset. |
| `parseClock('HH:MM')` | Minutes, up to 48:00. |
| `hasOpeningPeriods(hours)` | All seven day keys present and at least one valid period. |
| `isOpenAt(hours, iso)` | Open at that instant; periods are `[open, close)`. |
| `isOpenThroughout(hours, startIso, endIso)` | The whole visit fits in one continuous opening, including periods that run past midnight. |
| `openingsBetween(hours, startIso, endIso)` | The concrete opening periods inside a window, as instants. `search_places` clips them to the trip hours. |

Never read a weekday or an hour with `getUTCDay`, `getUTCHours`, `getDay` or `getHours`, and never format with the server's or the browser's time zone. On the published data, a search for places open on Friday 11/12/2026 at 09:00 finds 101 places when read in Vietnam time, but only 9 when read in UTC. At 23:00 it is 21 against 139.

## C5. The lecturer's eval formats

`travel-eval/README.md` fixes four formats. `src/eval-format.mjs` converts each to ours; nothing else reads them.

| Eval format | Ours | Adapter |
| --- | --- | --- |
| Request `{ id, asOf, dates, hours: { from, to }, startingPoint, budget, interests: { member: [...] } }` | C8 request `{ dates, dayStart, dayEnd, budget, interests, start: { placeId }, asOf }` and the party `[{ label, interests }]` | `readEvalRequest(text, { data })` |
| Budget `{ kind: 'individual', amount }`, `{ kind: 'group', total, members: [{ id, cap? }] }` | C2 `{ kind: 'individual', amountVnd }`, `{ kind: 'group', totalVnd, memberCapsVnd }`; a member with no cap gets the total, so the lowest cap set binds | `readEvalRequest` |
| Stop `{ date, place, start: 'HH:MM', end, items: [{ item }] }` | C3 stop `{ placeId, itemIds, startAt, endAt }`, `+07:00` instants; `24:00` is the next midnight | `toInternalStop`, `toEvalStop`, `evalStopProblems` |
| Weather `{ days: { date: { holiday, rain: [24 percents] } } }` | C9 table, only the request's forecast window `asOf`..`asOf + 6` | `weatherFromEval(json, { asOf })`, `inForecast(asOf, date)` |
| Plan line `{ requestId, stops, perPersonCost: { member: VND }, toolCalls, seconds }` | the agent's schedule, `compute_cost`'s `perPersonCost` and the run (C6) | `src/plan-cli.mjs` |
| Tool-log line `{ requestId, seq, tool, args }` | the agent's `onToolCall` entry | `src/plan-cli.mjs` |

- **Tool arguments are the eval's** (`docs/agent.md`, "The seven tools"): `get_profile { member }`, `search_places { type?, district?, setting?, date?, time?, priceLevel? }`, `get_menu { place }`, `get_travel_time { from, to }`, `get_weather { date, hour? }`, `compute_cost { stops }`, `validate_plan { stops }`, with stops in the plan format. Any other argument is refused by the tool, so every logged call has the structure the eval checks.
- **Members** are named by label: `me` on an individual budget, the request's member ids in a group. In the app they are `me` or `m1`, `m2`… in group order.
- **Items:** every member takes each item of a stop once, so a stop never has `qty` or `for`. A stop always has at least one item (C3), so `NO_ITEM` cannot happen.
- **Counts:** `toolCalls` is the number of lines logged for the request, and `seconds` is the wall time of the whole request, so neither can disagree with an independent measurement.
- **Rules.** The eval's rules are ours under other names:

| Eval | Ours (C3) |
| --- | --- |
| `PLACE_NOT_FOUND`, `PLACE_NOT_CANDIDATE`, `ITEM_NOT_FOUND` | `place-or-item-exists` |
| `CLOSED` | `opening-hours` |
| `TRAVEL_TIME`, including the first stop of each day from `startingPoint` at `hours.from` | `travel-gap` |
| `RAIN`, above 60% inside the forecast window | `rain` (no forecast outside the window) |
| `OVER_AMOUNT`, `OVER_CAP`, `OVER_TOTAL` | `spending` |
| `OUTSIDE_REQUEST` | `trip-window` |
| `EMPTY_DAY` | `empty-day` |
| `SCHEMA` | `schema` |
| `TOOL_LIMIT`, `TIME_LIMIT` | the run limits (C6) |

A fake-model run of the agent command on the dev set passes `eval.mjs` (`test/plan-cli.test.mjs`): no violation, every tool call with the correct structure. The real run, with the model, goes in `runs/dev/` with its report (`npm run plan:dev`, then `npm run eval:dev`).

## C6. Agent run accounting (implemented in `src/agent.mjs`; Linh stores it)

Every agent run keeps one record, carried across phase A (candidates) and phase B (schedule):

```js
draft.run = { toolCalls, repairRounds, elapsedMs, limitHit: null | 'tool-calls' | 'repair-rounds' | 'time', modelCalls, inputTokens, outputTokens }
```

- Limits from the brief: at most 12 tool calls, 2 repair rounds and 90 seconds per run, counted from the first model call to the last, across both phases.
- The agent stops at its first check after 90 seconds, so `elapsedMs` can be a few milliseconds above 90 000. That is valid only with `limitHit: 'time'`; the confirmation API refuses any other run over 90 seconds.
- When a limit is hit, the agent stops and returns its best draft with `limitHit` set and a `warning`. It does not throw. `proposeCandidates` returns `{ candidates, memo, run, warning }` and `buildSchedule` returns `{ schedule, spending, issues, run, warning }`; the confirmation API stores them on the draft, on the server. See [`agent.md`](agent.md).
- The review screen shows a red warning whenever `draft.run.limitHit` is set. Save refuses such a draft with `409` and `rule: 'limit-warning'`.
- Pins are always kept and removed places never come back. A schedule that breaks this is refused with `rule: 'selection'` and is not stored. A pin that cannot fit is reported to the user as a validation problem (`422`), not as a server error (`502`).
- The counters written to `plans.jsonl` and `tool-log.jsonl` by the CLI are the same numbers as `draft.run`.
- The scheduler plans its calls: it keeps two for the final `compute_cost` and `validate_plan`, enough for every date's first stop and every pinned place, and two for one repair before it adds any other stop. A run therefore ends with the limits unbroken, or with the best draft and a warning.

## C7. Identity from the session (contract for Linh)

- `authenticate(request)` returns `{ userId }` from a verified session, or `null`. Unauthenticated calls get `401`.
- Every tool receives a server-built context `{ userId, groupId, budget, member, party, trip, interests }`: `member` is the caller's label, `party` the trip's members by label with their interests, `trip` the day start and end. The model never supplies a user id, a group id, a budget or the trip hours, and `get_profile { member }` reads only a member of the caller's own party.
- Request bodies never contain identity. C8 refuses `userId`, `groupId`, `email`, `members` and `ownerId`. For `POST /plans` (C11) the group is the caller's group in the group store; an optional `groupId` only chooses among the caller's own groups.
- Nothing is visible to other members before Save succeeds. Members get `404` for a draft they do not own.

## C8. Trip request

```js
{
  dates: ['YYYY-MM-DD', …],        // 1 to 3 real days, unique, in order
  dayStart: 'HH:MM', dayEnd: 'HH:MM', // local Vietnam time; dayEnd ≤ 24:00
  budget: { kind: 'individual', amountVnd } | { kind: 'group', totalVnd, memberCapsVnd },
  interests?: [string],            // at most 10, each 1–40 characters
  start?: { placeId },             // a place in the travel matrix; each day starts there at dayStart
  asOf?: 'YYYY-MM-DD'              // the planning day; not after the first date
}
```

- `validateTripRequest(request, { data })` returns `{ ok, issues: [{ rule: 'schema', path, detail }] }`. The budget is checked by C2.
- `dayWindows(request)` returns `[{ date, weekday, startAt, endAt }]` with `+07:00` instants, for the planner and the prompt.
- Multi-day plans use the same schedule shape (C3): stops on later days simply have later dates.
- `tripWindowIssues({ stops }, request)` returns a `trip-window` issue for each stop that is not inside one of the day windows. The agent repairs it; Save refuses it.
- `startTravelIssues` returns a `travel-gap` issue when the first stop of a day leaves less time after `dayStart` than the ride from `start`, and `emptyDayIssues` an `empty-day` issue for each date with no stop. `requestIssues(plan, request, data)` runs all three; the validator of C10 adds them when it knows the request.
- `asOf` decides the 7-day forecast window (C9). The server sets it to the Vietnam date on which the plan is made and refuses one in the request body; the agent command takes it from the eval request.
- The windows do not depend on the interests, so `dayWindows` checks the request without them: an eval group may have more than ten interests together.

## C9. Weather, holidays and the rain rule

```js
createWeatherTable([{ hour, rainProbability }], { holidays: [{ date, name }] }) → {
  rainProbabilityAt(iso), maxRainProbabilityDuring(startIso, endIso),
  isHoliday(date), holidayName(date)
}
rainIssues({ stops, data, weather }) → { issues: [{ rule: 'rain', stopIndex, detail }], unknownStopIndexes }
RAIN_THRESHOLD = 0.6; isRainy(p) is p > 0.6
```

- `hour` is an instant on the hour with an offset; `rainProbability` is 0 to 1. The Open-Meteo adapter (Vũ) divides its percent by 100 and builds the table; tests use recorded entries, never the network.
- A visit is judged on the **worst hour it touches**, not on its start time only. A known rainy hour always counts. Otherwise a visit with any hour outside the forecast is "unknown": it is listed in `unknownStopIndexes`, never treated as dry, and the UI shows that the forecast is missing.
- Only `indoor_outdoor: "outdoor"` places can break the rain rule (45 of 150).
- Holidays come from the same provider; the product owners' `opening_hours_note` is shown to the user but is not parsed.
- A fixed forecast (`travel-eval/dev-set/weather.json`, `runs/team/weather.json`, `PA3_WEATHER_FILE`) is in the eval's format and read by `weatherFromEval` (C5): for one eval request only its forecast window, for the deployment every day.
- Open-Meteo is credited (CC BY 4.0) in the UI and `docs/data-credits.md`.

## C10. The backend validator's entry point

`validate_plan`, Save and the agent command run the same rules: Vũ's `validatePlanForSave` in `src/plan-validator.mjs`, merged in PR #10.

```js
validatePlanForSave({ plan, data, weather, budget, group, start }) → issues[]
createPlanValidator({ data, weather, start, request }) → validatePlan({ plan, budget }) → issues[]   // src/plan-validation.mjs
```

- `data` is C1, `weather` is a C9 table, `budget` is a C2 budget taken from the session or the group, never from the request body. `start` is the trip's optional start place (C8).
- `issues` are `{ rule, stopIndex?, detail }` with the rule names of C3. An empty list means the plan passes.
- It is synchronous and makes no network call. It runs the shape check (C3) first, then the rules, using C2, C4 and C9 instead of its own copies.
- `createPlanValidator` binds the data, the forecast, the start and the request of one trip, so the agent's `validate_plan` tool and the agent command call it with the plan and the session budget only. With a request, a plan of the right shape is also checked with `requestIssues` (C8). The deployment's Save calls `validateForSave` of C11, which adds the same rules and the current forecast.
- Version 2 of this contract asked for a `createPlanValidator` export in `src/plan-validator.mjs`. Version 3 uses the merged validator as it is and binds it in `src/plan-validation.mjs` instead, so the validator workstream has nothing more to change.

## C11. The agent service (`POST /plans`)

The deployment sets `PA3_INTEGRATION_MODULE=./src/team-integration.mjs`. The server passes its place data, group store and draft store to `createIntegration`, which returns three functions.

**`POST /plans`** runs phase A and stores a private draft (`docs/confirmation-contract.md`):

```js
{ party: 'group', groupId?, request: { dates, dayStart, dayEnd, interests?, start? } }
{ party: 'solo', budgetVnd, request: { … } }
```

| Status | When |
| --- | --- |
| `201` `{ planId, phase: 'candidate-review', run, candidates }` | Phase A proposed 8 to 12 places. The draft holds the trip, the budget, the run counters and the phase A memo, on the server. |
| `401` | No session. |
| `404` `group-not-found` | The caller is not a member of that group, or has no group. |
| `409` `group-choice-required`, `group-caps-missing`, `plan-in-progress` | Several groups and no `groupId`; a member has not set a cap; the caller's previous request is still running. |
| `429` `plan-quota-reached` | The account has started 5 plans in the last hour or 20 in the last day (`PLAN_QUOTA`). The body names the window (`limit`, `max`); `Retry-After` gives the seconds until it has room. No model call is made. |
| `422` `invalid-plan-request`, `too-few-open-places` | A field the server owns (owner, members, caps, a budget in the request), an invalid trip (C8), or fewer than 8 suitable places open. |
| `502` `agent-failed`, `503` `agent-limit-reached` | The model failed, or phase A hit a limit before it had candidates. No draft is stored. |

- The budget of a group trip is `{ kind: 'group', totalVnd, memberCapsVnd }` from the group store at request time; each member sets their own cap first. A solo trip's budget is `{ kind: 'individual', amountVnd: budgetVnd }`.
- Candidates keep the agent's fields (C6) and add `timeOfDay`, the screen's name for `partOfDay`.
- The server adds `asOf`, the Vietnam date of the request, and refuses an `asOf` sent by the client. The agent gets the caller's label and the party in group order, each member with the interests of their own profile.

**`buildSchedule({ planId, ownerId, candidates, pinnedPlaceIds, run })`** is the confirmation API's callback. It reads the owner's draft, runs phase B with the counters carried over and returns `{ schedule, run }`. Places missing from `candidates` are the user's removals.

**`validateForSave({ plan, data, budget, group, draft })`** runs C10 with the current forecast, then the request rules of C8 (`trip-window`, the ride from the start, `empty-day`) against the draft's trip.

The model key (`ANTHROPIC_API_KEY`) and the model id (`ATP_MODEL`) are server environment variables only. The integration refuses to start without a key. The forecast is the live Open-Meteo forecast, refreshed hourly, or the fixed file named by `PA3_WEATHER_FILE`.

## Change log

- v5, 11/12/2026: C11 adds the plan quota: `429` `plan-quota-reached` after 5 plans an hour or 20 a day per account. A plan counts once it reaches the model, failed or not. Phase B refuses pins that cannot fit in the calls (`too-many-pins`) and a schedule with no stop (`no-stop-fits`), and the confirmation API passes both on as `422` `schedule-not-possible`. A model call that fails for a passing reason is tried again at most twice inside the 90 seconds.

- v4, 10/12/2026: C5 implemented for the published `travel-eval` (requests, plans, tool log, weather, rule names). C1 moves to `shared-data/` (the product owners' `data/` at 50d277c and the dev set's weather) and pins `travel-eval/`. The tools take the eval's arguments (C7 context gains the member label, party and trip hours). C8 adds `asOf`, the ride from the start place and `empty-day`; C3 adds `empty-day`. C9 reads fixed forecasts in the eval's format. C10's validator takes the request.

- v3, 10/12/2026: C10 now names the merged validator, bound by `src/plan-validation.mjs`; VU-12 is no longer needed. C11 added: the agent service behind `POST /plans`. C3 and C8 add the `trip-window` rule. C6 allows a run that stopped at the time limit to measure slightly over 90 seconds.

- v2, 09/12/2026: C6 now names the agent's actual return values; C10 added, the validator entry point that `validate_plan` and the agent command call.
- v1, 09/12/2026: first version, written before the `travel-eval` package was published.
