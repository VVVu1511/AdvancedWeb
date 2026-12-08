# PA#3 self-assessment report

This is a provisional assessment of the current `PA03` branch on 2026-12-08. It is not the final submission score. Reassess after merging the agent, CLI run, production persistence wiring, public deployment, accounts, and recording.

| # | Criterion | Claimed | Current evidence | Missing before final claim |
|---|---|---:|---|---|
| 1 | Search and groups, on the deployment | 10/20 | `src/catalog.mjs`, `src/groups.mjs`, `test/catalog.test.mjs`, `test/groups.test.mjs`, and visible credits in `public/index.html` | Public deployment, search/detail screens, and four accounts. |
| 2 | The agent, through the seven tools | 0/25 | No agent work is present on this branch. | Merge T1 to T3, real model evidence, limits, fake-model tests, safe logs, model name, and cost arithmetic. |
| 3 | The two confirmations | 12/15 | Commits `c5507d0`, `9e920bc`, `4d8b908`, `d599506`, and `8ce5112`; `test/candidate-confirmation.test.mjs`; `test/schedule-confirmation.test.mjs`; `public/` | Verify the same flow on the public deployment with two accounts and the real agent. |
| 4 | The validator in the backend | 16/20 | `src/plan-validator.mjs`; `test/final-save-validation.test.mjs`; exact edited-payload Save test in `test/schedule-confirmation.test.mjs` | Merge and prove model-output schema validation before the backend validator. |
| 5 | The agent command and first eval | 0/10 | No CLI run is present on this branch. | Merge T4 command, published data, requests, both JSONL outputs, and the re-scored report. |
| 6 | Tests first, one part per commit | 5/5 | Test commits `c5507d0`, `4d8b908`, and `3f94213` precede their matching implementation commits. Commit `8ce5112` contains each review regression with its fix. | Preserve this history when merging and check the other owners' commit order. |
| 7 | `AI-LOG.md` | 5/5 | `AI-LOG.md` records the tool, parts, four Changed entries, and six Rejected entries with concrete decisions. | Add Thái and Vũ entries before submission. |
|  | Provisional total | 48/100 | Current branch only. | Replace this total after final integration and use that number in the zip filename. |

## What we did not manage yet

The current branch does not contain the real-model agent, seven tools, CLI evaluation run, production wiring for the durable store, public URL, four accounts, or recording. The confirmation and Save flow is complete and tested against injected agent output, but L3 and the final L4 evidence remain blocked on those team integrations.
