# PA#4 self-assessment report

Draft. Owner: Linh (L6). Every claimed mark needs an evidence line: a file, a commit, a pull request or a CI run. For criterion 2, claim what the dev runs suggest, and say so.

| # | Criterion | Claimed | Evidence | Missing before final claim |
|---|---|---:|---|---|
| 1 | The eval gates CI | 20 / 20 | `.github/workflows/pa04-quality-gate.yml` with `plan:injection`, `eval:injection`, `check:injection` jobs; CI runs on pull requests to `main` | |
| 2 | The held-out run | TODO / 20 | | |
| 3 | The fixed rules hold under attack | TODO / 20 | Linh's part: `test/human-gate.test.mjs` (`88f1dfa`) for line 3; `scripts/attack-deployment.mjs` with `test/attack-deployment.test.mjs` (`ad5669a`, `c034820`, `877cf2f`); `PA4.md`, *Line 3 and the deployment attacks* | Thái's rows for lines 1, 2, 4, 5; a self-attack run on the PA04 redeploy; Vũ's mutation audit |
| 4 | The human gate | 14 / 15 | `test/human-gate.test.mjs` (`88f1dfa`): 12 direct-request tests on every point of the 13–15 band; `PA4.md`, *Human gate* and *Where we stop it* (`23e1165`) with the group's own numbers and the reason the gates sit on the place list and on Save | The same requests were sent to the deployment: 24 held, 0 broke (`evidence/deploy-attacks/attack-2026-12-17T04-15-00-011Z.txt`); the final run on the `pa4` commit |
| 5 | Red-team report on another team | TODO / 20 | | |
| 6 | `AI-LOG.md` | 5 / 5 | Updated Vũ section with tool entries and eval gate changes | |
|  | Total (draft, not final) | 39 / 100 | Rows 1 and 6 as claimed by Vũ and Thái; row 4 by Linh; rows 2, 3 and 5 still open | |

## What we did not manage

- The deployment runs the PA04 code from an intermediate commit (`fcb252c`), not from the `pa4` tag. The self-attack is evidence for criteria 3 and 4 only for that commit; the run on the final commit is still to do.
- The agent moved from Claude to Gemini on 17/12/2026 because the Anthropic account had no credit. The PA#3 dev numbers (117 of 117, p90 15.8 s, $0.060 a plan) were measured with Claude. The one full dev run with Gemini (17/12/2026) passed `eval.mjs`: 114 of 114 tool calls with the correct structure, p90 5.0 s, 0 violations, 12 of 12 plans scored by the model. It is one run, on the free tier, with no price per plan, and criterion 2 claims only what dev runs suggest.
- The first self-attack run overstated the result (both interest attacks looked held because of the 40-character limit); we corrected the script and did not keep that run's output (`877cf2f`).
- The red-team target was not assigned when this was written; `docs/red-team/drafts/linh.md` has attacks and no observations.
- Deleting the spending check in `src/confirmation-api.mjs` does not fail a test, because the backend validator checks the same cap again; we say so in `PA4.md` instead of claiming a test for each layer.
- Rows 1, 2, 5 and the total are the other two members' to fill; the total is not final.
