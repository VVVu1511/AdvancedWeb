# PA#3 self-assessment report

This is a provisional assessment of the current `PA03` branch on 2026-12-09. It is not the final submission score. Reassess after merging the agent, CLI run, production persistence wiring, public deployment, accounts, and recording.

| # | Criterion | Claimed | Current evidence | Missing before final claim |
|---|---|---:|---|---|
| 1 | Search and groups, on the deployment | 10/20 | `src/catalog.mjs`, `src/groups.mjs`, four configured test accounts, session tests, group tests, and visible credits | Public deployment and search/detail screens. |
| 2 | The agent, through the seven tools | 0/25 | No agent work is present on this branch. | Merge T1 to T3, real model evidence, limits, fake-model tests, safe logs, model name, and cost arithmetic. |
| 3 | The two confirmations | 12/15 | Test-first confirmation fixes, session-authenticated routing, four configured accounts, restart-safe group authorization, 109 offline tests, and `public/` | Verify the same flow on the public deployment with two accounts and the real agent. |
| 4 | The validator in the backend | 16/20 | `src/plan-validator.mjs`; `test/final-save-validation.test.mjs`; exact edited-payload Save test in `test/schedule-confirmation.test.mjs` | Merge and prove model-output schema validation before the backend validator. |
| 5 | The agent command and first eval | 0/10 | No CLI run is present on this branch. | Merge T4 command, published data, requests, both JSONL outputs, and the re-scored report. |
| 6 | Tests first, one part per commit | 4/5 | The new required fixes use four test-first commit pairs. `AI-LOG.md` explains why three earlier commits share one timestamp. | Preserve this history when merging and check the other owners' commit order. |
| 7 | `AI-LOG.md` | 5/5 | `AI-LOG.md` records the tool, parts, twelve Changed entries, and seven Rejected entries with concrete decisions. | Add Thái and Vũ entries before submission. |
|  | Provisional total | 47/100 | Current branch only. | Replace this total after final integration and use that number in the zip filename. |

## What we did not manage yet

The current branch does not contain the real-model agent, seven tools, CLI evaluation run, fixed backend validator integration, public URL, or recording. Linh's confirmation, session, four-account configuration, application routing, persistence, and production entry point are complete. Production startup intentionally remains blocked until the team integration module exists.
