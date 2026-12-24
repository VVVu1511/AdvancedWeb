# AI usage log, PA#5

One section per member. Each entry names the tool, the part it worked on, and real *Changed* and *Rejected* decisions with the commit that shows them. Write an entry when the decision is made, not at the end. The PA#4 log stays in `PA04/AI-LOG.md`.

## The model in production, and what one plan cost

Owner: Thái. The deployment runs `gemini-3.5-flash-lite`, the name the API itself reports. Plan `5ac2c4a7-146e-4dd9-bee9-e493001af158` (24/12/2026, one person, one day) took one model call: 1,962 input and 764 output tokens, $0.0025 at list price, read from the trace. The key is on the free tier, so $0 was billed. The log lines are in `docs/observability/events-2026-12-24.jsonl`.

## Thái

Parts: logs, metrics, traces and the alert; weather and holidays; report a problem; travel companions. Tool for every entry: Claude Code.

| Date | Part | What the AI proposed | Decision and why | Commit |
|---|---|---|---|---|
| 22/12 | Weather | Ask Open-Meteo for 16 days, so that the forecast reaches 1 January. It was already written in the team plan. | **Rejected.** The brief says a 7-day forecast, and the agent checks rain only 7 days ahead. With a longer table the validator would refuse rain the agent never saw. The plan's advice is corrected. | `128b4d7` (the advice), `be4e6e4` (7 days kept) |
| 22/12 | Agent | When code scored a plan, the page said "The AI model did not answer in time". | **Changed.** A run against a fake API that answered `400` showed the same sentence, which was then false. It now says the model gave no usable answer. | `f321c78` |
| 22/12 | Cost | Log two amounts for each model call: the $0 really billed on the free tier, and the list price. | **Changed.** The log keeps the list price only, or `null` for a model whose price we do not know. The dashboard says once that $0 is billed, and counts the calls without a price. | `f321c78`, `baf045e` |
| 22/12 | Weather | 15 more minutes for each ride on a holiday. | **Changed: the assistant got it wrong.** A script that planned 600 random trips, each with and without a holiday, found two holiday plans with an empty day. The code that picks a day's first stop still allowed for a ride without the 15 minutes. | `be4e6e4`, fixed in `39dee07` |
| 22/12 | Objective | Log every phase that ends without an error as `ok`. | **Changed.** A trip with fewer than 8 open places is answered `422`, yet it counted as a plan returned in time. It is now a refusal, which the objective leaves out. | `f321c78`, fixed in `1681f49` |
| 22/12 | Reports | A note field for the reporter, kept out of the log and the prompts. | **Rejected.** A stop and one of four kinds are enough, and without the field no such text can leak. | `40b8163` |
| 24/12 | Deployment | Leave `ATP_MODEL` unset, because the default model was fine. | **Changed: the assistant got it wrong.** The first plan on the deployment was scored by code. Its log line held a `404`: Google no longer serves `gemini-2.5-flash` to new keys, and our tests use a fake model, so none could catch it. The variable is set and the default is changed. | `c60a83c`; log in `docs/observability/` |
| 24/12 | Objective | Count every plan that comes back within 60 seconds as good, also one that code scored. | **Changed: the assistant got it wrong.** The page gives the model up at 45 seconds, so a dead model could never set off the alert. The log of 24/12 at 13:38 showed it: the model answered `404` and the request was "good". Such a plan is now a miss. With a local API that answers `404`, the alert fired on the third request. | `1d3af6f` |
| 24/12 | Dashboard | Count every refused Save as a violation the validator blocked. | **Changed.** A Save of someone else's plan (`404`) was counted too, and a refused edit of a saved plan could be missed. Only the validator's rules count now, and those edits are added. | `1d3af6f` |
| 24/12 | Alert and log | Send one notification when the alert fires; append each log line to the file. | **Changed: the assistant got it wrong.** Probes of the failure paths showed that a notification the webhook refused (`429`) was never sent again, and that a line cut by a killed process also lost the next one. It is now sent again after the next request, and a cut line is ended at start-up. | `01b1f1c` |
| 24/12 | Agent and weather | Return the best draft when a day stays empty; say nothing when an hour has no forecast. | **Changed.** In 3,000 random hard trips 36 drafts had an empty day, and the user learned it only when Save refused. The page now names the day, and the hours without a forecast. Filling such a day by force was not done: the 12 tool calls are already spent. | `01b1f1c` |
| 24/12 | CI and deployment | Call the red check on the pull request "Gemini was busy" and run it again. | **Changed: the assistant got it wrong.** The same check then went red on `main` and Railway skipped the deployment. The model log said `429`, 15 requests a minute: the PA#4 and PA#5 checks use one key at the same time. The command now rests between requests and plans a refused one again; all six plans must still be scored by the model. | `c36c275`, `2cf0db3` |
| 24/12 | Tests | Compare fixed dates in the tests with today's real date. | **Changed: the assistant got it wrong.** Run as if on 31/12 and 1/1, three tests failed, which would have stopped every deployment in the marking window. They now run on a fixed clock. | `2cf0db3` |

## Vũ

Parts: places, accounts, your places, groups, posts; the post-mortem; CI. Tool: Antigravity (and OpenCode handoff).

| Date | Part | What was proposed / done | Decision and why | Commit |
|---|---|---|---|---|
| 22/12 | Features (V2, V3, V5) | Initial handoff left `src/features/groups.mjs` (conflicting `/groups` prefix), hardcoded `users[0]` instead of `request.userId`, and lacked check-in/admin/store enforcement. | **Changed.** Removed conflicting `groups.mjs` (`/groups` is owned by `groups-api.mjs`), switched all features to `request.userId`/`request.role` and `context.store(...)`, enforced 403 check-in on reviews and admin approval on promotional posts. | `47595f7` |
| 22/12 | Places (V1) | `places-api.mjs` emitted `photos` without `src` and did not filter `"chưa rõ"` licenses; `place.html` had no gallery or tile map. | **Changed.** Filtered out unclear licenses, added `src` + 12 category SVG placeholders in `public/images/`, downloaded Wikimedia Commons thumbnails, and added `#place-gallery` + OpenStreetMap tile map pin (`#place-map-view`). | `dadf163` |
| 22/12 | Post-mortem (V6) | Document the 17/12/2026 CI model-loss incident with all 7 timeline markers. | **Verified.** Saved `run 49974680905` artifact (`503 UNAVAILABLE` in `model-log.jsonl`) to `docs/postmortem/evidence/`, verified all 5 commit timestamps, and explicitly noted missing Anthropic billing screenshot and unknown pre-Gemini deploy impact. | `docs/postmortem/` (since renamed `2026-12-16-model-gate.md`) |
| 22/12 | CI (V7) | Add daily scheduled live-model check to `.github/workflows/pa05-quality-gate.yml` while keeping `PA05 test` check name. | **Changed.** Added `schedule` (`0 2 * * *` UTC) and `PA05 eval` job (`plan:injection`, `eval:injection`, `check:injection`, `if: always()` artifact upload). | `.github/workflows/pa05-quality-gate.yml` |
| 24/12 | Pages of parts 2, 3 and 9 (written with Claude Code by Thái, with Vũ's consent) | The pages of 22/12 only showed data: no way to set an interest, check in, review, post, like or approve. The posts page read `{posts: […]}` as an array, so it said "undefined posts" and "The server could not be reached", and it put what people wrote into the page as HTML. | **Rewritten.** The three pages and the review form now do what the API allows, and text goes in as text. A post that waits for an admin no longer takes likes or comments, and a second review of a place replaces the first. | `67c6113` |
| 24/12 | Maps (the same session) | The first version of the map of visits asked OpenStreetMap only. On the network we tested from, its address did not resolve, so the map stayed empty. | **Changed.** The page then asks our own server, which fetches only tiles of the area around the places. | `67c6113` |
| 24/12 | Post-mortem (the same session) | The version of 22/12 started the incident at 09:21 on 17/12. The gate had already been red at 15:06 on 16/12 (run 49749857621). A new draft then said that plans on the site were scored by code; the code deployed that day shows that they would have failed. | **Corrected both** from the run logs and commit `4e14d80`, set out in the seven sections of the brief, with owners and status for each follow-up. | `f4196ce` |

## Hùng Linh

Parts: deployment; manual mode; editing together; the manual-mode comparison; the submission.

Tool for every entry: Codex.

| Date | Part | What the AI proposed | Decision and why | Commit |
|---|---|---|---|---|
| 23/12 | Editing together | Accept an edit after checking `baseVersion`, then await the validator and write it. | **Changed.** Two requests could pass the first check before either write. A second version check now runs after the asynchronous validator; an interleaved test proves exactly one writer wins and the other receives `409`. | `7db7b91` |
| 23/12 | Manual comparison | Fill the comparison document with local timings so the table was complete. | **Rejected.** Criterion 4 requires production time from `run.opened` and `plan.saved`. The committed protocol kept every result explicitly unobserved until the deployed run. | `7db7b91` |
| 24/12 | Deployment | Treat `/healthz` as enough proof of the release. | **Changed.** Health does not identify code. `/version` now returns `ATP_COMMIT`, and `npm run deploy` sets it from the exact Git commit before uploading. | release commit containing `src/features/version.mjs` |
| 24/12 | Comparison | Omit `groupId`, because each seeded account normally belongs to one group. | **Changed after a real refusal.** Persisted production state put the account in two groups, so the first r01 attempt returned `409 group-choice-required`. Every measured request then named the fully capped demo group; the refused attempt remains documented. | release evidence commit |
| 24/12 | Comparison | Compare only medians. | **Changed.** The report also keeps all 20 ids and raw timing lines, balances first-mode order, and explains r09 from its trace: 10,861 ms in model scoring versus 3 ms in schedule construction. | release evidence commit |
