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

- **Eval gate CI workflow**: Added `.github/workflows/pa04-quality-gate.yml` with `plan:injection`, `eval:injection`, and `check:injection` jobs to enforce the real-model eval gate for the injection test set.
- **Quality gate commands**: Documented `plan:injection`, `eval:injection`, `check:injection` scripts from `package.json` that run the injection eval set through planning, evaluation, and verification.
- **Agent card format**: Ensured agent cards comply with A2A v1.0 specification (supporting the integration with Linh's agents).
- **Dependency pinning**: Created and verified `uv.lock` with real pinned package versions from `docs/sources.md` (`a2a-sdk@1.4.1`, `google-adk@2.16.1`, `langgraph@1.3.2`, `crewai@1.15.51`).

### Rejected

## Hùng Linh

Tool: TODO

### Changed

### Rejected
