# AI usage log

## Hùng Linh workstream

Tool: OpenAI Codex

Parts: candidate confirmation, schedule confirmation, sharing and Save gate, deployment web boundary, tests, and evidence draft.

### Changed

1. The first UI pass ended after candidate confirmation with a placeholder saying the schedule was ready. I replaced it with editable place, item, start, and end fields, a server-calculated per-person estimate, and a Save action that sends the exact edited schedule to backend validation. Evidence: commits `9e920bc` and `d599506`.
2. Vũ's temporary Save endpoint returned `validation: passed` but did not persist or share a plan. I kept the backend validator call and added a separate confirmation API that stores one shared schedule only after validation. A second group member receives `404` before Save and the shared plan after Save. Repeated Save returns the original shared schedule. Evidence: commits `4d8b908` and `d599506`.
3. The confirmation API initially covered only pin and remove behavior. I added a guard that checks the agent's produced schedule. It refuses a schedule that drops a pinned place, restores a removed place, or introduces a place outside the confirmed shortlist. Evidence: commits `c5507d0` and `9e920bc`.
4. The HTTP boundary always JSON-encoded response bodies, which would send HTML with surrounding quotes. I changed it to send string and buffer bodies directly while preserving JSON encoding for API objects. Evidence: commits `3f94213` and `7d3f527`.
5. Copilot found that overlapping confirmations could overwrite a winning schedule, non-finite scores could reach the browser, null stops could break reload, and removed-card opacity reduced contrast. I added reproductions for each case, then rechecked the live draft after the asynchronous build, tightened input checks, and kept removed-card text at full opacity. Evidence: commit `8ce5112`.
6. The first confirmation store used process memory only. I added `JsonMapStore`, persisted every draft phase change, and tested reload with a new store instance. The deployment still needs a host volume or database path, but the confirmation API no longer assumes a plain `Map`.
7. After the product owners' data arrived, Thái's required-fixes review showed that phase-B warnings were lost and manual edits could restore removed places. Tests in `49a866a` reproduce those paths. `790e0bf` stores the C6 run record, blocks warning drafts, and applies C3 plus selection checks to generation, edits, and Save.
8. The first review total used the fallback ticket field and one item. Tests in `1ab888c` move the flow to the published-data fixture, cover several `itemIds`, group limits, and individual trips. `c7bbe13` replaces the local arithmetic with C2 `computeSpending`.
9. Browser times previously followed the viewer's time zone and rows exposed raw IDs. Tests in `bcfd43a` fix the expected Vietnam display and menu delivery. `a8d497a` uses C4 time conversion, sends `+07:00`, and renders retained places with priced menu checkboxes. Tests `4c832d2` and fix `2bb2d95` add visible group totals and both spending limits.
10. The repository had no C7 session implementation or application router. I added test-first coverage for generic credential failures, HttpOnly cookies, expiry, logout, owner-only draft access, and shared group routing. The browser now keeps the workspace hidden until `/session` confirms the user.
11. I added four public `@example.test` accounts and a real `npm start` entry point. Development mode supports UI, login, groups, persistence, and health checks. Production mode refuses to start until `PA3_INTEGRATION_MODULE` exports both the real schedule builder and fixed Save validator, so an incomplete deployment cannot look valid.
12. Copilot found five session and restart hazards after the branch rename. I added failing tests first, then introduced browser request generations with abort signals, kept the workspace active when logout fails, moved password checks to asynchronous scrypt, swept expired tokens on login, and persisted group IDs, memberships, caps, and invite links alongside plans. The full suite increased to 109 tests.
13. The revised Classroom task moved the dev-set publication to 10/12 and submission to Tuesday 15/12 at 22:00. I re-ran all 276 offline tests and the published evaluator, added a release evidence gate, and prepared a validated single-machine Fly configuration with persistent storage. The gate deliberately fails while the deployment URL, recording URL and final self-assessment are missing.
14. After the server key was added locally, I validated the Fly configuration and attempted app creation. Fly rejected the request before creating any resource because the account has no payment method or prepaid credit. I kept the key in the ignored `.env`, removed the uncreated app-specific config, and recorded billing as the deployment blocker instead of claiming a URL exists.
15. I moved the deployment to Railway Free, transferred the model key through stdin without printing it, attached a 0.5 GB `/data` volume and deployed the Docker image. Public verification used three paid model calls in total: the happy path, direct validator evidence and the 38.6-second recorded walkthrough. The live service preserved the group id and shared plan across a restart, and a scan of every delivered browser script found no key pattern.

Commits `be12f81`, `7c5b35d`, and `9b41e94` have the same timestamp because Codex ran three sequential `git commit` commands in one automated terminal batch and Git records commit time to the second. Their parent chain and separate diffs preserve the actual order. The history was not rebased, rebuilt, or force-pushed.

### Rejected

1. Rejected exposing a draft to anyone who belongs to the group. Group membership grants read access only after a validated Save. Before Save, only the verified draft owner can read candidates or the schedule.
2. Rejected trusting a browser or model-provided user ID. Every confirmation route uses the `userId` supplied by the authenticated HTTP boundary.
3. Rejected calculating spending in the model or trusting a total sent by the browser. The server resolves each checked place and menu item and calculates ticket plus item cost in code.
4. Rejected sharing the best draft returned after an agent limit. A draft with a warning receives `409 limit-warning-draft` on Save and stays private.
5. Rejected changing `data/dataset.json` to fabricate eight candidate places for a demo. Candidate confirmation accepts the real agent's 8 to 12 candidates, while final Save still resolves every stop against the checked catalog.
6. Rejected claiming a deployment URL, four accounts, recording, or agent run before those artifacts exist. `PA3.md` marks each one as pending.
7. Rejected deploying the current branch only because Fly credentials were available. The branch still has no real agent or CLI run, so that URL would not satisfy L3 and could incur hosting cost without producing valid evidence.
8. Rejected creating a Fly app, moving the `pa3` tag or packaging a submission without the server-only model key and public walkthrough evidence. The real agent is now merged, but production startup correctly requires `ANTHROPIC_API_KEY`; tagging an unverified deployment would turn a visible blocker into misleading evidence.

## Vũ workstream

Tool: OpenAI Codex

Parts: dataset loading/search, groups/caps, backend validator, direct-request tests, catalog deep-clone tests, GroupStore.findOwned() tests, GroupStore + JsonMapStore persistence tests

### Changed

1. Fixed `src/http.mjs` line 15: `maxBytes` was referenced but never defined. Corrected to `maxBodyBytes`, the destructured parameter defaulting to 1 MiB. The undefined reference caused `createHttpServer()` to throw `ReferenceError`, failing all HTTP server tests (9 tests across `http.test.mjs`, `web-app.test.mjs`, `application.test.mjs`).
2. Resolved the merge conflict in `src/groups.mjs`: kept `spendingCapVnd: null` (PA03-Vu default — members start uncapped, set later via `setPersonalCap`) instead of `spendingCapVnd: totalCapVnd` (main's version). Preserved main's persistence layer: `#storage` field, constructor accepting `{ storage }`, `#persist()` after create/invite/join/setPersonalCap, and `findOwned()`.
3. Added V4 direct-request validator tests in `test/final-save-validation.test.mjs`: closed place (opening-hours), over-lowest-cap member (spending), short travel gap (travel-gap), invented place (place-or-item-exists), item from another place (place-or-item-exists), rainy outdoor stop (rain), and start place that cannot reach first stop (travel-gap).
4. Added V1 catalog search tests in `test/catalog.test.mjs`: search by category, type, price level, combined filters, deep clones of detail/menu, empty results, unknown place id.
5. Added `GroupStore.findOwned()` tests in `test/groups.test.mjs`: owned groups, groups belonging to other users, users with no groups, multiple owned groups.
6. Added `GroupStore` + `JsonMapStore` persistence tests in `test/groups.test.mjs`: group creation, invitations, joining, and personal spending caps survive storage restart.

### Rejected

1. Rejected `spendingCapVnd: totalCapVnd` (main's version for join/create) — starting every member with the full group total defeats per-member caps; members should start uncapped (`null`) and set caps individually via `setPersonalCap`.
2. Rejected exposing a draft to anyone who belongs to the group. Group membership grants read access only after a validated Save. Before Save, only the verified draft owner can read candidates or the schedule.
3. Rejected trusting a browser or model-provided user ID. Every confirmation route uses the `userId` supplied by the authenticated HTTP boundary.
4. Rejected calculating spending in the model or trusting a total sent by the browser. The server resolves each checked place and menu item and calculates cost in code via C2 `computeSpending`.
5. Rejected changing `data/dataset.json` to fabricate eight candidate places for a demo. Candidate confirmation accepts the real agent's 8 to 12 candidates, while final Save still resolves every stop against the checked catalog.

## Thái workstream

Tool: Claude Code (Claude Opus 5.5)

Parts: shared contracts C0 to C11, member profiles, the seven agent tools, the agent loop and its three limits, the scheduler, the server-side model adapter, the adapter to the lecturer's eval formats, the agent command, the agent service behind `POST /plans`, the deployment integration, the trip request form, place search and detail (API and pages), the group pages, tests.

### Changed

1. The first contracts draft said 126 of 143 places are open at 09:00 on a Friday when read as UTC. Recounting on the published data gave 101 open in Vietnam time against 9 in UTC (and 14 against 135 at 23:00). I replaced the figure before Vũ and Linh used it. Evidence: `docs/required-fixes-vu-linh.md`, VU-2.
2. The fake scorer in the agent tests gave negative scores from the eleventh place on, which the 0 to 10 check rightly refused. I fixed the fake in its own test commit without changing any assertion. Evidence: `cece93b`.
3. A smoke run on the published data showed a group of four losing interests, because the search capped interests at 10. A failing test came first (`4ccae0e`), then the tool accepted every distinct interest of the seventeen and the agent stopped cutting them (`2fd2fdd`).
4. Contract C10 version 2 asked Vũ for a new `createPlanValidator` export. PR #10 merged `validatePlanForSave({ plan, data, weather, budget, group, start })` instead, which already fits. I changed the agent side, not the validator: `src/plan-validation.mjs` binds it to the data, the forecast and the start, and the command uses it by default. Evidence: `00cc5f9`, `2f45a4d`.
5. A browser check of the full flow scheduled a 24-hour market at 00:00 the day before the trip. `search_places` reported whole opening periods, and nothing checked the requested days and hours. Tests in `2d1322c`, then `2e4df3d`: the tool reports only the open time inside the window, and a `trip-window` rule makes the agent repair, and Save refuse, a stop outside the trip.
6. The confirmation API refused any run over 90 000 ms with `502`, but the agent stops at its first check after 90 seconds, so a time-limited run measured a few milliseconds more and its best draft was lost. Test `46f5b49`, fix `65c31fb`: over 90 seconds is valid only with `limitHit: 'time'`.
7. The seed profiles used ids that no test account had, so `get_profile` would have returned empty profiles in the deployment. Test `6fe86fc` ties the seed to `config/test-accounts.json`; fix `17bbe00`.
8. Only a group's owner could be found from the session (`findOwned`), so a member who joined could not plan for the group. Test `5faa49a`, then `groupsOf` in `0d2e2a8`.
9. `eval.mjs --check-data` refused the trimmed `atp-data-export/` copy (no `checked_at`). I moved to the product owners' `data/` at `50d277c`, the version the dev set names, pinned by hash. Tests `4caf78f` and `b44e992`, then `525ac4d` and `74e45b9`.
10. The published tool-call log takes one place or one pair per call (`get_menu { place }`, `get_travel_time { from, to }`), so the batch arguments the first tools used would all have had the wrong structure. Tests `5d0ef0a`, then `c5391b9`: the tools take exactly the eval's arguments.
11. With those arguments, the model could not be given every menu and travel time to place the times within 12 calls. I moved to the brief's other fallback: the model scores and frames, greedy code places the times and counts its calls. Tests `5110a3b`, then `7c67939`.
12. Claude's first budget test for that agent expected the wrong stop: on a solo trip the market outranks the cafe, so the walk never reached a stop the budget refuses. I fixed the test in its own commit (`7361815`) so it tests the rule, not a guess.
13. A run in the service dropped a pinned 850,000 VND set menu, because the stops walked before it had spent the money. Test `4e28f7d`, then `3cd528a`: the pinned places' menus come first and their money is kept.
14. Converting the team requests to the eval's format showed that a group of four with twelve interests together was refused by the app's ten-interest rule, first when reading the request, then in the validator. Tests `979e306` and `a236e64`, fixes `402543b` and `04a63ef`.
15. The cost per plan was an estimate until the real run: 4,500 input and 2,000 output tokens, about $0.06. The committed dev-set run (`runs/dev/summary.json`, commit `734fa16`) measured 91,004 input and 17,885 output tokens for 12 plans: 91,004 × $4/M + 17,885 × $20/M = $0.722, so $0.060 per plan with Claude Opus 5.5. The total held, but the split did not: about 7,600 input and 1,500 output tokens per call. I replaced the estimate with the measured figure in `README.md`, `PA3.md` and `docs/agent.md`. The published `eval.mjs` reports PASS on that run, and re-scoring the committed files gives the same report.
16. While planning the deployment, Claude pointed out that `POST /plans` had no limit per account. The four test accounts are public in `PA3.md`, so anyone could start plans until the model key's spend limit stopped the agent for the markers too. Tests `be57246`, then `3726b98`: each account may start 5 plans an hour and 20 a day, and the next request gets `429` with `Retry-After` and no model call. A failed model call counts, because it was paid for.
17. Reviewing the failure paths before the deployment, Claude found that `src/claude-model.mjs` turns the SDK's retries off ("retries stay with the agent's time limit"), but the agent never retried. One overloaded answer (529) cost the whole plan, in the app and in the agent command. Tests `64d0375`, then `d90932a`: a passing failure (408, 409, 429, 5xx, a dropped connection) is tried again at most twice, inside the 90 seconds, and each try is counted and logged.
18. A grid of 1- to 3-day trips with 1 to 6 pins on the published data showed three faults. Pinning many places made phase B send an empty plan to `compute_cost` and fail with a 502. A 3-day trip with two pins on day one left that day empty, because the scheduler kept 2 calls back for each later day's first stop, which needs only its menu call when there is no start place. And a pin open at noon lost its slot to a pin that opens at 18:00. Tests `97c1058` and `8dc2dc4`, fixes `38dba74` and `c64819b`. Every case in the grid now places every pin, or answers 422 with how many stops fit.
19. `src/team-integration.mjs` awaited the first Open-Meteo forecast with no time limit, so a forecast server that never answered would keep the deployment from starting. Test `906cdb2`, fix `b694da2`: start-up waits 10 seconds at most, then the feed keeps loading in the background.

20. Claude's first composed-app test for search passed no account, and the session store refuses to start without one, so the test failed in its setup before any search. I fixed the setup in its own commit (`cf124f0`), with no assertion changed.
21. The first group page said that until every member sets a cap, only the group total limits a plan. Reading `src/agent-service.mjs` showed that the server refuses the plan (`409 group-caps-missing`). The page now says the group can plan once every member has set a cap, and the trip form marks a group that is still waiting.
22. The browser check of the group page showed a cap of 0 VND as "Free", because the page reused the ticket-price formatter; a cap of 0 is a real limit. It also showed member names in capitals and an invite link that did not change the sign-in text when only the fragment changed. All three were fixed before the commit.
23. Asked whether the search and group pages were right from every angle, Claude reviewed them again against a running server instead of answering yes, and found seven faults the tests had missed: a malformed id (`/places/%E0%A4%A`) gave a 500; a place open since the evening before showed today's hours; the time field did not search; a replaced search cleared the busy state early; no cache header; id order instead of names; a Copy button that stayed "Copied". Tests `8d7c0f7`, fixes `33b2b04` and `3809a18`. The browser check of those fixes then showed 24-hour places as "00:00–00:00 (next day)": test `b059f35`, fix `c88d04f`.

### Rejected

1. Rejected letting the model call tools freely, and then letting it place the times. Code calls the tools in a fixed order, the model scores and frames the places through structured JSON, and code places the times (the brief's section 5 fallback). A run never makes a thirteenth call, and `tool-log.jsonl` always matches `toolCalls`.
2. Rejected writing a stand-in validator inside the agent while Vũ's was pending. The command refused to run until the backend validator was merged, so `validate_plan` and Save never disagree.
3. Rejected taking an owner, group members, caps or a budget from a request body or from the model. `POST /plans` takes the user from the session and the caps from the group store, and refuses those fields with `422`.
4. Rejected clamping `elapsedMs` to 90 000 to pass the confirmation check. That would misreport the run time; contract C6 states the exception instead.
5. Rejected committing an estimated run, or running the requests with a placeholder key. Until the key was available, `docs/agent.md` gave the estimate with its arithmetic and called it an estimate. The committed run in `runs/dev/` is the real one, unedited, with the report `eval.mjs` wrote for it.
6. Rejected sending model prompts to the server log. Tool calls and token usage are logged with the plan id; prompts stay in the agent command's `model-log.jsonl`, which holds place data and interests only.
7. Rejected editing `eval.mjs`, the dev set or the data, or adding our own fields to eval requests. The team requests were converted to the eval's format instead, and the agent command keeps every proposed place as the user's first confirmation.
8. Rejected reporting the agent's own clock as `seconds`, or any count other than the logged calls as `toolCalls`. `seconds` is the wall time of the whole request, so an independent measurement cannot find less.
9. Rejected letting pinned places skip the 12-call budget, or raising it, so that more pins fit. The limit is the brief's, and the rubric scores criteria 2 to 4 as 0 without it. The agent refuses the pins that cannot fit, says how many stops fit, and lets the user pin fewer.
10. Rejected putting the invite token in the link's path or query, where it would reach the server log. It sits in the fragment, and the page joins only when the signed-in user presses Join, so a link opened by mistake adds no one.
11. Rejected a front-end framework or a single-page rewrite of the trip page for search and groups. The pages are plain HTML and ES modules like the existing UI, with no build step, so the deployment and the CSP stay as they are. The logic each page needs is in `public/place-search.mjs` and `public/group-view.mjs`, tested in Node.
12. Rejected requiring sign-in to search. The place data holds nothing personal and is in the repository, so search and place pages are public and read-only; groups, plans and caps still need the session.
