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

- **Part 1 — Places (V1, images & map):** `public/images/` (Wikimedia Commons thumbnails + 12 category SVG placeholders: p001–p050+ JPG files, placeholder-art_culture.svg through placeholder-street_food.svg), `public/place.html` (gallery-section + photo-section with credit-list), `public/place.js` (renders `place.photos` array with `photo.src`, `photo.author`, `photo.page`, `photo.license`; OpenStreetMap tile map pin via `place.lat`/`place.lon`; fallback to type-based placeholder when no photos), `test/place-media.test.mjs` documents the media integration pattern.
- **Part 2 — Accounts:** `src/features/profile.mjs`, `public/profile.html`; `test/profile-feature.test.mjs`; `47595f7`, `67c6113`.
- **Part 3 — Your places:** `src/features/my-places.mjs`, `src/features/reviews.mjs` (`403` without a check-in), `public/my-places.html`, `public/visit-map.mjs`, `public/place-member.mjs`; `test/my-places-feature.test.mjs`, `test/reviews-feature.test.mjs`, `test/member-pages.test.mjs`; `47595f7`, `67c6113`.
- **Part 4 — Groups:** `src/groups-api.mjs`, `public/groups.html`, `public/groups.js`; `test/groups-api.test.mjs`.
- **Part 9 — Posts:** `src/features/posts.mjs`, `public/posts.html`; `test/posts-feature.test.mjs`, `test/member-pages.test.mjs`; `47595f7`, `67c6113`.
- **Maps on networks that cannot reach OpenStreetMap:** `src/features/tiles.mjs`, `public/map-tile.mjs`; `test/member-pages.test.mjs`; `67c6113`.
- **Criterion 5 — Post-mortem:** `docs/postmortem/2026-12-16-model-gate.md`, with the log lines of six runs in `docs/postmortem/evidence/gate-runs.txt` and the files of run 49974680905 beside it.
- **CI:** `.github/workflows/pa05-quality-gate.yml` (`PA05 test`, `PA05 eval`, daily at 09:00 UTC+7; first scheduled run due 25/12/2026); `e372b3a`.
- Tried in a browser on a local server on 24/12/2026 with a member, a business and an admin account. The pages of parts 2, 3 and 9 were not yet on the deployment then.

## Evidence from Thái (parts 5, 8, 10; criterion 3)

- Parts 5, 8 and 10 were tried on the deployment on 24/12/2026; what was and was not tried is in `docs/observability/README.md`.
- Unhappy paths of these parts: `test/edge-cases.test.mjs`; `01b1f1c`.
- Part 5, weather and holidays: `src/open-meteo.mjs`, `src/weather-notices.mjs`, `rideOn` in `src/agent.mjs`; `test/weather-holidays.test.mjs`; `be4e6e4`.
- Part 8, report a problem: `src/features/reports.mjs`, `public/report.html`; `test/reports.test.mjs`; `40b8163`.
- Part 10, travel companions: `src/features/companions.mjs`, `src/companion-match.mjs`, `public/companions.html`; `test/companions.test.mjs`; `dea9f3c`.
- Criterion 3, logs by one id and the trace: `src/agent-service.mjs`, `src/ops-metrics.mjs`, `public/ops.html`; `test/agent-trace.test.mjs`, `test/ops.test.mjs`; `f321c78`, `baf045e`.
- Criterion 3, dashboard: `computeMetrics` in `src/ops-metrics.mjs`; from production: `docs/observability/dashboard-2026-12-24.jpg`.
- Criterion 3, objective and alert: `src/slo-alert.mjs`, `test/slo-alert.test.mjs`; `81157d9`, `1d3af6f`. It fired in production on 24/12/2026 at 13:58:31 (UTC+7), in a rehearsal with a 1-second limit; `alert.fired` and `alert.sent` are in `docs/observability/events-2026-12-24.jsonl`, and the message is in `docs/observability/discord-2026-12-24.webp`.
- Criterion 3, spend against the cap: `src/model-prices.mjs` and the dashboard; measured on 24/12/2026: $0.0025 for one plan at list price, $0.0049 of the $5 cap for the month ($0 billed, free tier).

## Evidence from Linh (parts 6, 7; criteria 1, 4)

TODO

## What we did not manage

TODO

- Thái: the alert is checked when a plan request ends. A server that is down, or a site nobody uses, sets off nothing.
- Thái: in 3,000 random trips made to be hard (short hours, low budgets, many pins, rain, holidays), 36 drafts still had a day without a stop. The page names the day and the validator refuses to Save it; the user adds a stop by hand.
