# PA#5 self-assessment report

Every claimed mark needs an evidence line: a file, a commit, a pull request, a CI run, a dashboard or a line range of a log. Each owner writes the evidence under their own heading below; on 24/12 Linh copies it into the table and checks the total against the zip's file name, so the table has one editor.

| # | Criterion | Owner | Claimed | Evidence |
|---|---|---|---:|---|
| 1 | A public deployment of `pa5` | Linh | TODO / 10 | |
| 2 | The rest of the scope | Vũ, Thái, Linh | TODO / 25 | |
| 3 | Logs, metrics and traces | Thái | TODO / 20 | |
| 4 | Agent against manual mode, on 10 requests | Linh | TODO / 15 | |
| 5 | One incident post-mortem | Vũ | TODO / 20 | |
| 6 | `AI-LOG.md` | all three | TODO / 10 | |
|  | Total | | TODO / 100 | |

## Evidence from Vũ (parts 1, 2, 3, 4, 9; criterion 5)

TODO

## Evidence from Thái (parts 5, 8, 10; criterion 3)

- Part 5, weather and holidays: `src/open-meteo.mjs`, `src/weather-notices.mjs`, `rideOn` in `src/agent.mjs`; `test/weather-holidays.test.mjs`; `be4e6e4`.
- Part 8, report a problem: `src/features/reports.mjs`, `public/report.html`; `test/reports.test.mjs`; `40b8163`.
- Part 10, travel companions: `src/features/companions.mjs`, `src/companion-match.mjs`, `public/companions.html`; `test/companions.test.mjs`; `dea9f3c`.
- Criterion 3, logs by one id and the trace: `src/agent-service.mjs`, `src/ops-metrics.mjs`, `public/ops.html`; `test/agent-trace.test.mjs`, `test/ops.test.mjs`; `f321c78`, `baf045e`.
- Criterion 3, dashboard: `computeMetrics` in `src/ops-metrics.mjs`; screenshot from production: TODO.
- Criterion 3, objective and alert: `src/slo-alert.mjs`, `test/slo-alert.test.mjs`; `81157d9`. The time it fired in production, with its log lines: TODO.
- Criterion 3, spend against the cap: `src/model-prices.mjs` and the dashboard; measured amount: TODO.

## Evidence from Linh (parts 6, 7; criteria 1, 4)

TODO

## What we did not manage

TODO
