# PA#3 submission record

Status: release evidence complete on 11/12/2026. Submission is due Tuesday, December 15, 2026, 22:00. Merge the release branch through review, rerun the release gate on the exact commit, then tag and package it.

## Deployment and test accounts

- Deployment URL: <https://web-production-d9a8b564.up.railway.app>
- Group account 1: `linh1@example.test` / `PA3-Linh-2026!`
- Group account 2: `thai2@example.test` / `PA3-Thai-2026!`
- Group account 3: `vu3@example.test` / `PA3-Vu-2026!`
- Group account 4: `member4@example.test` / `PA3-Member-2026!`

Each account may start 5 plans an hour and 20 a day (`429` `plan-quota-reached` after that), because the accounts are public and every plan calls the model. The four accounts must contain no real personal data. Verify candidate review with one account, draft privacy with a second account, and group visibility with both accounts after Save.

## Place data

- Current version: product owners' `data/` at commit `50d277c` (DuyITLOR/ai-travel-planner), checked 24/11/2026: the version the lecturer's dev set names.
- Current directory: `shared-data/`, with the dev set's `weather.json` copied in. The lecturer's eval package (version of 10/12/2026) is in `travel-eval/`.
- Integrity: `test/published-data.test.mjs` checks every file of `shared-data/` and `travel-eval/` byte for byte by SHA-256.
- Product credits: OpenStreetMap, Wikimedia, Open-Meteo, and OSRM. The confirmation UI displays all four credits.

## Agent command and committed run

- Agent command: `npm run plan -- --data shared-data --requests travel-eval/dev-set/requests.jsonl --weather travel-eval/dev-set/weather.json --out runs/dev` (also `npm run plan:dev`), then `npm run eval:dev` for the eval report. See `docs/agent.md`.
- Requests files: the lecturer's dev set (12 requests), and `runs/team/requests.jsonl`, six team requests in the eval's format: a group of four with different caps, museums on a Monday (closed weekday), an outdoor trip on a rainy afternoon, two days, a tight individual budget, and a start place. Fixed forecast: `runs/team/weather.json` (`npm run plan:team`, `npm run eval:team`).
- Committed run folder: `runs/dev/`, the lecturer's dev set (12 requests), run with the real model on 11/12/2026. It holds `plans.jsonl`, `tool-log.jsonl`, `model-log.jsonl`, `summary.json`, `eval.json` and the `eval.mjs` report `eval-report.txt`.
- `eval.mjs` result: **PASS**. 12 plans, no violation, no plan over a cap or the group total, 117 of 117 tool calls with the correct structure, p90 15.823 s, slowest 16.168 s, at most 11 tool calls in a plan. Re-scoring with `npm run eval:dev` gives the same report.
- Model and cost per plan: Claude Opus 5.5 (`claude-opus-5-5`), measured on the committed dev-set run (`runs/dev/summary.json`): 91,004 input tokens × $4/M + 17,885 output tokens × $20/M = $0.364 + $0.358 = $0.722 for 12 plans, so **$0.060 per plan**.

Do not edit the published data or `eval.mjs`. Re-score the committed output with the lecturer's copy before replacing these fields.

## Recording

- Recording URL: <https://raw.githubusercontent.com/VVVu1511/AdvancedWeb/PA3-LINH-02/PA03/evidence/pa3-walkthrough.webm>
- Maximum length: 5 minutes.
- Required path: request, 8 to 12 scored candidates, pin and remove, first confirmation, schedule and per-person spending review, manual edit, Save, then visibility from a second member account.

## Local verification and startup

From this directory:

```sh
npm test
npm start
```

The Linh workstream currently covers candidate confirmation, editable schedule review, code-calculated per-person spending, private drafts, exact-payload backend validation, idempotent Save, post-Save group visibility, blocked sharing for limit-warning drafts, static UI delivery, and `/healthz`.

## Repository evidence

- Pull requests: confirmations and validator integration [#8](https://github.com/VVVu1511/AdvancedWeb/pull/8), real agent [#13](https://github.com/VVVu1511/AdvancedWeb/pull/13), limit fixes [#15](https://github.com/VVVu1511/AdvancedWeb/pull/15), search and groups [#16](https://github.com/VVVu1511/AdvancedWeb/pull/16).
- Current local result: 276 offline tests pass on Node.js 22 or newer.
- Search and groups (criterion 1): `src/places-api.mjs` (`GET /places`, `GET /places/:id`), `src/groups-api.mjs` (`GET /groups`, `GET /groups/:id`), and the pages `public/search.html`, `public/place.html` and `public/groups.html`. Tests: `test/places-api.test.mjs`, `test/groups-api.test.mjs`, `test/browser-helpers.test.mjs`, `test/web-app.test.mjs`.
- PA03 CI workflow: `.github/workflows/pa03-quality-gate.yml`.
- Required-check evidence: `evidence/setting.png`.
- Durable state adapter: `src/json-map-store.mjs`. It atomically stores groups, drafts, and shared plans and reloads them after restart.
- Session and application wiring: `src/session-api.mjs`, `src/application.mjs`, and `src/server.mjs`.
- Agent handoff contract: `docs/confirmation-contract.md`.
- Public verification on 11/12/2026: all four accounts signed in and read the same persisted group; search and place detail passed; one real group plan completed both confirmations, a manual menu edit and Save; a second member received `404` before Save and `200` after; duplicate Save returned the same shared plan; the deployed validator refused closed hours, invented place and item ids, a short gap and spending above the lowest cap; the shared group and plan survived a Railway restart; delivered JavaScript contained no model-key pattern.

## Final release checklist

- Keep the Railway service and its `/data` volume available until the PA#4 marks are released.
- Run `npm test`, `npm run eval:dev` and `npm run release:check`; then tag the exact commit `pa3` and push the tag.
