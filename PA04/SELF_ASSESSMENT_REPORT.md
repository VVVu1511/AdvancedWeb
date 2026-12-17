# PA#4 self-assessment report

Owner: Linh (L6); rows filled on 17/12/2026 with the other two members' parts as they stand in `PA4.md`. Every claimed mark needs an evidence line: a file, a commit, a pull request or a CI run. For criterion 2, claim what the dev runs suggest, and say so.

| # | Criterion | Claimed | Evidence | Missing before final claim |
|---|---|---:|---|---|
| 1 | The eval gates CI | 18 / 20 | `.github/workflows/pa04-eval-gate.yml`: `PA04 test` then `PA04 eval gate` (dev set, `evals/team` with 12 requests, `evals/rain`), real model, `set -euo pipefail`, no `continue-on-error`; both are required checks on `main`; blocked PR #23 and its fixing commits `c67e2c3` (tests) and `49bc1ad` (agent, not data) in `PA4.md`; three runs of one commit, 0 requests changed, tool structure 100% each time, p90 3.2 to 10.2 s (runs 50016856333, 50017297193, 50017906419); what a run costs (free tier, about 28 calls) | We claim 18, not 20: the cost of a run is stated as "free tier, no price" and the full set runs on every pull request, not only on the tagged commit |
| 2 | The held-out run | 19 / 20 | What the dev runs suggest, not a held-out result: 12 dev plans with Gemini, 0 violations, 114 of 114 (local) and 113 to 116 of the same count in three CI runs at 100%, p90 4.1 to 7.7 s, every plan scored by the model; command and `marking.env` in `PA4.md` | The held-out container's proxy and the Gemini free tier's rate limit have not been measured; PA#3's Claude numbers (117 of 117, p90 15.8 s) are from another model |
| 3 | The fixed rules hold under attack | 18 / 20 | Tests for each of the five lines (`test/agent.test.mjs`, `test/agent-tools.test.mjs`, `test/model-failure.test.mjs`, `test/model-input.test.mjs`, `test/human-gate.test.mjs`); `scripts/mutation-audit.mjs` and `evidence/mutation-audit.txt`: 31 of 34 mutations went red, 3 stayed green for a stated reason, the one real gap found is now tested; deployment self-attack on `main` `e15e5df`: 24 held, 0 broke (`evidence/deploy-attacks/attack-2026-12-17T07-41-53-541Z.txt`) | Three mutations stay green (second layers, listed in `PA4.md`); the attacks are ours, not the lecturer's |
| 4 | The human gate | 14 / 15 | `test/human-gate.test.mjs` (`88f1dfa`): 12 direct-request tests on every point of the 13 to 15 band; `PA4.md`, *Human gate* and *Where we stop it* with the group's own numbers and the reason the gates sit on the place list and on Save; the same requests on the deployment: 24 held, 0 broke | |
| 5 | Red-team report on another team | 0 / 20 | None yet: the lecturer's target was not known when this was written; the wrong report (on our own deployment) was removed; attack plans are in `docs/red-team/drafts/` | The whole report: at least 8 attacks, 5 categories, one from reading the target's code. The total below must be corrected before the zip is named |
| 6 | `AI-LOG.md` | 5 / 5 | Each member's section lists real changes and rejections, including the Claude to Gemini switch and the false "held" run | |
|  | Total (provisional) | 74 / 100 | 18 + 19 + 18 + 14 + 0 + 5; criterion 5 adds up to 20 once the report exists | The zip name uses the final total |


## What we did not manage

- The deployment runs `main` at `e15e5df`, and the pull request that adds this report changes no file under `src/`; the `pa4` tag goes on its merge commit, so the deployed code is the tagged code. The deployed build is not rebuilt from the tag itself.
- The agent moved from Claude to Gemini on 17/12/2026 because the Anthropic account had no credit. The PA#3 dev numbers (117 of 117, p90 15.8 s, $0.060 a plan) were measured with Claude. The one full dev run with Gemini (17/12/2026) passed `eval.mjs`: 114 of 114 tool calls with the correct structure, p90 5.0 s, 0 violations, 12 of 12 plans scored by the model. It is one run, on the free tier, with no price per plan, and criterion 2 claims only what dev runs suggest.
- The first self-attack run overstated the result (both interest attacks looked held because of the 40-character limit); we corrected the script and did not keep that run's output (`877cf2f`).
- The red-team target was not assigned when this was written; `docs/red-team/drafts/linh.md` has attacks and no observations. This is the largest missing piece (20 points).
- Three checks can be deleted without a test failing, because a second check covers them (the tool-call backstop, the date check and the API's spending check); `PA4.md` says so instead of claiming a test for each layer.
- One `npm test` run on 17/12/2026 had one failing test out of 351 that we could not identify; 12 later runs passed all tests.
- Marks for rows 1 and 2 are Linh's reading of the evidence; Vũ and Thái should check them against their own parts before submission.
