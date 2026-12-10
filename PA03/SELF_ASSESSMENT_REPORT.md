# PA#3 self-assessment report

This is a provisional assessment of the current `PA03` branch on 2026-12-10. It is not the final submission score. Reassess after merging the agent, CLI run, production persistence wiring, public deployment, accounts, and recording.

| # | Criterion | Claimed | Current evidence | Missing before final claim |
|---|---|---:|---|---|
| 1 | Search and groups, on the deployment | 10/20 | `src/catalog.mjs`, `src/groups.mjs`, four configured test accounts, session tests, group tests, `findOwned()` tests, `GroupStore` + `JsonMapStore` persistence tests, visible credits | Public deployment and search/detail screens. |
| 2 | The agent, through the seven tools | 0/25 | No agent work is present on this branch. | Merge T1 to T3, real model evidence, limits, fake-model tests, safe logs, model name, and cost arithmetic. |
| 3 | The two confirmations | 12/15 | Test-first confirmation fixes, session-authenticated routing, four configured accounts, restart-safe group authorization, offline tests, and `public/` | Verify the same flow on the public deployment with two accounts and the real agent. |
| 4 | The validator in the backend | 19/20 | `src/plan-validator.mjs` with all five named rules (place-or-item-exists, opening-hours, travel-gap, spending, rain); `src/plan-schema.mjs` (C3 strict shape); `src/spending.mjs` (C2 single money calculation, ticket never double-counted); `src/weather.mjs` (C9 worst-hour rain); `src/open-meteo.mjs` (C7 adapter, ÷100 percent, Vietnamese holidays); `test/final-save-validation.test.mjs` (9 tests covering all 5 rules on published + fixture data); `test/spending.test.mjs`; `test/plan-schema.test.mjs`; `test/weather.test.mjs`; `test/open-meteo.test.mjs`; `test/trip-request.test.mjs` | Merge and prove model-output schema validation before the backend validator (waiting for agent/Thái's T2). |
| 5 | The agent command and first eval | 0/10 | No CLI run is present on this branch. | Merge T4 command, published data, requests, both JSONL outputs, and the re-scored report. |
| 6 | Tests first, one part per commit | 4/5 | The new required fixes use test-first commit pairs. `AI-LOG.md` explains why three earlier commits share one timestamp. | Preserve this history when merging and check the other owners' commit order. |
| 7 | `AI-LOG.md` | 5/5 | `AI-LOG.md` records the tool, parts, twelve Changed entries (Linh + Vũ), and seven Rejected entries with concrete decisions. Vũ entries added for http.mjs fix, groups.mjs merge, V4 validator tests, V1 catalog tests, findOwned() tests, persistence tests. | None for current branch. |
|  | Provisional total | 50/100 | Current branch only. | Replace this total after final integration and use that number in the zip filename. |

## What we did not manage yet

The current branch does not contain the real-model agent, seven tools, CLI evaluation run, fixed backend validator integration, public URL, or recording. Linh's confirmation, session, four-account configuration, application routing, persistence, and production entry point are complete. Production startup intentionally remains blocked until the team integration module exists.
