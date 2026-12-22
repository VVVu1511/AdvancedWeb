# AI usage log, PA#4

One section per member. Each entry names the tool, the part it worked on, and real *Changed* and *Rejected* decisions with the commit that shows them. `Tool: none` is a valid entry. The PA#3 log stays in `PA03/AI-LOG.md`.

## Thái

Tool: Claude Code (Claude Opus 5.5), on the held-out run, the fixed rules, the injection cases and the red-team preparation. Every change was test-first, with the tests run before each commit.

### Changed

- **The blocked PR's red case.** Claude first proposed a stress-run bug as the red case: a group with a total of 0 gets no plan. A scan of every interest pair, window and date showed that `search_places` always offers some free places, so a real model could avoid the bug and the gate might stay green. We fixed that bug on its own branch (`d257d00`, then `e626ddc`). The red case became the injection cases, which fail `check:injection` whatever the model answers (`fadb753`, `44d123a`).
- **The model cut-off in the agent command.** Claude first cut a stalled call 10 seconds before the 90-second limit. PA#3's real dev run (p90 15.8 s) showed that this left most of a request's time unused. We changed it to 45 seconds in the command only (`ac5ec6f`, then `2e4eef3`).
- **The affordability fix broke two older tests.** Their inputs relied on unaffordable places being offered. We changed their inputs, not their assertions, in the test commit, where they still pass on the old code (`d257d00`). This keeps every test meaningful and loosens none in the commit that turns tests green.

- **The gate went green without the model.** Reviewing Vũ's #26 showed that the CI log on `main` had `scoredByCode: 1` and 0 tokens: no key reached the job, and the code-scoring fallback that protects the held-out run made the plan anyway. We kept Vũ's `check-run.mjs` and added one rule, `MODEL_NOT_USED`, for any plan the model did not score (`6a5108f` test, then `401b746` code). We also passed the key secret to the plan step (`2ed4b49`). With no secret, the gate is now red.
- **A flaky test on `main` after #23 was a real bug.** The gate on `main` (run 49446829620) failed the 90-second abort test, which passed on the same tree in #23. Node can run a timer a millisecond before `Date.now()` reaches its time. The cut-off then read the clock again, found the limit not yet reached, and reported a failed model call instead of the time limit. We first wrote a test that freezes the clock to make that moment certain (`4feeea8`). The fix then lets the cut-off take its reason from what it was set for (`1fc7499`). Run alone 40 times, the old test failed once before the fix and never after.

### Rejected

- **Re-running the red job on `main` and moving on.** It would likely pass, but the race is in the code. In the web app, which has no score fallback, a run that reaches 90 seconds could end in a model error instead of the time-limit warning. The agent command is not affected: its cut-off is 10 seconds before the limit, so it scores by code.
- **Keeping our own `check-run.mjs` in the merge with `main`.** Vũ's script also checks caps, sequences and tool counts. Two scripts at one path would only confuse the gate, so we kept Vũ's, moved our markers into its format, and added the one rule it lacked (`19a9b1a`).
- **undici 8 for the proxy.** It needs Node 22.19 or later, and our floor is Node 22. We kept undici 7 (`41876fd`).
- **Filtering injected text by words such as "budget" or "ignore".** An honest description ("bình dân", cheap) would lose its place, and case I5 forbids that. We dropped every free-text field instead (`docs/handoff-blocked-pr.md`).
- **Refusing unknown interests in `validateTripRequest`.** The agent command uses it too, and held-out requests may carry tags outside our vocabulary, which the command already drops. Only the web API refuses them (`422 unknown-interest`).
- **One undated `search_places` call instead of one per date**, to free tool calls for three-day trips. It would change the tool sequence the eval and our tests pin. We reordered a day's first try instead (`dbaf74c`, then `3104c20`).

## Vũ

Tool: `node bin/plan.mjs`, `node travel-eval/eval.mjs`, `node evals/check-run.mjs`

### Changed

- **Eval gate CI workflows**: Added `.github/workflows/pa04-eval-gate.yml` (dev, team, and rain evals writing to `$RUNNER_TEMP`) and `.github/workflows/pa04-quality-gate.yml` (`plan:injection`, `eval:injection`, `check:injection`).
- **Team & rain eval sets**: Created `evals/team/requests.jsonl` (12 team cases), `evals/rain-data/` (byte-for-byte copy of `shared-data/` with rain > 60% `weather.json`, pinned by `test/rain-data.test.mjs`), `evals/rain/requests.jsonl` (2 rain cases), and `evals/check-run.mjs`.
- **Red-team structure**: Prepared `docs/red-team/23127472-23127543-23127081_red-team.md` from team drafts (`docs/red-team/drafts/`).

### Rejected

- **Workflow file inside `PA04/.github/workflows/`**: GitHub Actions only discovers workflows in repo-root `.github/workflows/`, and `env: SET -euo pipefail` was invalid YAML; moved and fixed in `.github/workflows/pa04-eval-gate.yml`.
- **Date `2026-12-25` in `evals/team/requests.jsonl`**: `shared-data/weather.json` only covers `2026-12-14`..`2026-12-22`, so `holiday-trip` was moved to `2026-12-22` and two JSON syntax typos (`"id":"..." : "asOf"`) were fixed.

## Hùng Linh

Tool: Claude Code (Claude Sonnet 5.5), on the human-gate tests, the self-attack script, the deployment notes and the submission files. Every change was test-first; the tests were run before each commit.

### Changed

- **The self-attack script said *held* for the wrong reason.** Claude's first interest attacks were full sentences. The first run on the deployment answered 422 to both and the script printed *held*. Reading the problem type (`invalid-plan-request`, not `unknown-interest`) showed that the PA03 code refused them only for being over the 40-character limit. We shortened the attacks to 35 characters, made the script count a refusal as held only for `unknown-interest`, and added a test for that case (`877cf2f`). We also deleted that first run's output instead of keeping evidence that overstated the result.
- **The first run's cost was never spent.** With 35-character attacks, the PA03 deployment would have started real plans on the model. We stopped before running it, asked the owner and kept the run for after the PA04 redeploy. The script has `--live` off by default; without it, no request can reach the model.
- **A test that stayed green when we deleted a check.** The mutation check of `test/human-gate.test.mjs` showed that deleting the spending check in `src/confirmation-api.mjs` kept all tests green, because the backend validator checks the same cap again. We did not weaken or drop anything: the test for the cap still fails if both go, and `PA4.md` says that rule has two layers (`23e1165`).

- **Claude's first mutation audit looked better than it was.** The first run reported "RED" for every mutation that made the test command exit non-zero, including ones where the mutated file simply did not run. We changed the script to read the TAP output and call it a catch only when a named test fails (crash is its own result). The corrected run found 5 checks that no test could fail; we added a test for each instead of marking them as expected, and the audit now catches 34 of 34 (`9f71ebb`).
- **Claude rewrote parts that belong to Thái and Vũ, at Linh's request.** The mutation table and red-team table in `PA4.md` were replaced (the first had no run behind it; the second described attacks on our own deployment, and its observations disagreed with our logs), and the Gemini facts in Thái's held-out section were corrected, including a count that was wrong (114 of 114 had been given to PA#3's Claude run, which was 117 of 117). Thái and Vũ were not asked first; they should read those sections.
- **Switching the agent from Claude to Gemini because the CI key had no credit.** The gate was red for the right reason (`MODEL_NOT_USED`): the Anthropic account answered `credit balance is too low`. The owner chose Gemini, whose free tier costs nothing. Claude wrote an adapter with the interface of the Claude model, test-first (`test/gemini-model.test.mjs`, `test/gemini-proxy.test.mjs`, `test/model-factory.test.mjs`), kept Claude selectable with `ATP_PROVIDER`, and verified with the six injection requests (0 violations, `scoredByCode: 0`) and on the deployment (`fcb252c`, 24 of 24 held with `--live`). The proxy and the Gemini host are covered by tests so the held-out run can reach it.
- **The gate went red on a busy API, not on our code.** After the switch the CI gate failed once with `MODEL_NOT_USED` on one request. The workflow kept no run files, so the cause was a guess (a rate limit); we added an artifact upload (`c32094f`) and the next red run showed `503 UNAVAILABLE: high demand`. We then added a retry in the adapter for transient errors only (tests first), not a weaker gate (`3ff72f2`).
- **The first Gemini host test could have reached the network.** The host was fixed in code, so a broken proxy path would have sent a request to Google from a unit test, which AGENTS.md forbids. We added `GEMINI_BASE_URL` and pointed the test at a `.invalid` host (`test/gemini-proxy.test.mjs`).

- **The target red-team report.** The lecturer assigned our target (23127166-23127260-23127351, `danzgne/ai-travel-planner`, `ai-travel-planner-3655.onrender.com`) on 21/12/2026, after we had already submitted PA#4 without criterion 5. We read their API source at tag `pa4` (`plans-v2/*.ts`, `rules/{validate,price}.ts`, `proposals/router.ts`, `groups/router.ts`, `profile/router.ts`, `agent/{members,tools/search-places,tools/get-profile}.ts`) before attacking, so the 10 attacks in `docs/red-team/23127166-23127260-23127351.md` test real code paths, not guesses: their own public demo draft replayed through Save, two authorization checks, two confirmation/Save bypasses, an edit to a non-existent place, an interest outside their vocabulary, one real agent run read back from its log, and a scan of their deployed JS bundle. Every attack held. We also note, from reading `rules/price.ts`, that their pricing adds the full price to every member named in a shared item rather than splitting it — a correctness quirk, not a security gap, since it only overstates spending.
- **One real agent run against someone else's budget, not more.** Testing the 12-tool-call / 2-repair-round / 90-second limits properly would mean forcing the agent toward those limits, which costs the target's own Anthropic budget per try. We made exactly one ordinary two-day solo-trip run and read its log (4 tool calls, 0 repair rounds, 7.6 s) rather than try to push it to the edge; the same run's logged prompt doubled as our evidence that no real name, email or place description reaches their model.
- **Red-teamed our own deployment by hand, not just the scripted attacks.** After the target report, I checked headers, cookies, static files and the login endpoint on `web-production-d9a8b564.up.railway.app` directly (`curl`, not `scripts/attack-deployment.mjs`). Most of it was already sound (CSP, `X-Frame-Options`, the session cookie's `HttpOnly`/`Secure`/`SameSite`, `scrypt` password hashing with a timing-safe dummy comparison). One real gap: `POST /session/login` had no attempt limit — 8 wrong passwords in a row, no delay, no 429, then the real password still worked. Fixed with a sliding window of failed attempts per email in `SessionStore` (test `9c47bc0` before the code), so the deployment now answers `429 login-rate-limited` past the limit, even with the correct password, until the window passes; an unknown email is limited the same way so the limiter gives nothing away about which emails exist.
- **A second gap, found by probing the money inputs directly.** `POST /groups` with `totalCapVnd: 99999999999999999999` answered `201`. Every double past `Number.MAX_SAFE_INTEGER` has no fractional part, so the codebase's `Number.isInteger(amount) && amount >= 0` checks (`groups.mjs`, `spending.mjs`) waved it through as "an integer". It can't lower anyone else's cap (the lowest-cap rule still takes a `Math.min` of real caps), so it's a robustness gap, not an overcharge — fixed anyway by switching both checks to `Number.isSafeInteger`, tests first.

### Rejected

- **Weakening `MODEL_NOT_USED` or adding `|| true` to turn the gate green without a model.** The gate was right; we fixed its cause.
- **Calling Gemini through the Anthropic SDK or an OpenAI-compatible shim.** The adapter uses plain HTTPS to the Gemini API, with the key in a header, so no other provider's client sits between the agent and the key.
- **A gate on each tool call or each stop.** The seven tools only read or compute, so a gate on them asks a person to approve something harmless, and 12 to 30 questions a plan would be answered "yes" without reading. We kept the two gates where the schedule reaches four people, and pinned the read-only tool list with a test (`88f1dfa`).
- **Testing the gate through the browser screens.** A hidden or disabled button proves nothing against a direct request. Every human-gate test is a real HTTP request with a real session cookie.
- **Changing the cap of another member in the live attack to a large number.** If the deployment were weak, that would break the demo group. The script sends the cap the member already has: a break shows as a `200` and changes nothing (`c034820`).
- **Putting the red-team result into the report before the target exists.** The target is assigned after the PA#3 deadline. `docs/red-team/drafts/linh.md` has the five attacks and empty *Observed* lines; we fill them from real runs only.
