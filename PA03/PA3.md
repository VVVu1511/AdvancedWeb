# PA#3 submission record

Status: integration in progress. Do not use this file for submission until every pending field below is replaced and rechecked on the public deployment.

## Deployment and test accounts

- Deployment URL: PENDING. Requires the team hosting account and the merged agent service.
- Group account 1: `linh1@example.test` / `PA3-Linh-2026!`
- Group account 2: `thai2@example.test` / `PA3-Thai-2026!`
- Group account 3: `vu3@example.test` / `PA3-Vu-2026!`
- Group account 4: `member4@example.test` / `PA3-Member-2026!`

The four accounts must contain no real personal data. Verify candidate review with one account, draft privacy with a second account, and group visibility with both accounts after Save.

## Place data

- Current version: product owners' `atp-data-export`, checked 24/11/2026 and exported 03/12/2026.
- Current directory: `atp-data-export/`.
- Integrity: `test/published-data.test.mjs` checks the four published files byte for byte by SHA-256.
- Product credits: OpenStreetMap, Wikimedia, Open-Meteo, and OSRM. The confirmation UI displays all four credits.

## Agent command and committed run

- Agent command: `npm run plan -- --data atp-data-export --requests runs/team/requests.jsonl --weather runs/team/weather.json --out runs/team/output` (also `npm run plan:team`). See `docs/agent.md`.
- Requests file: `runs/team/requests.jsonl`, six team requests: a group of four with different caps, museums on a Monday (closed weekday), an outdoor trip on a rainy afternoon, two days, a tight individual budget, and a start place. Fixed forecast: `runs/team/weather.json`.
- Committed run folder containing `plans.jsonl`, `tool-log.jsonl`, and the `eval.mjs` report: PENDING from T4.
- Model and cost per plan: Claude Opus 5.5 (`claude-opus-5-5`). Measured cost per plan: PENDING from the committed real run (estimate about $0.14, `docs/agent.md`).

Do not edit the published data or `eval.mjs`. Re-score the committed output with the lecturer's copy before replacing these fields.

## Recording

- Recording URL: PENDING after deployment.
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

- Pull request: <https://github.com/VVVu1511/AdvancedWeb/pull/8>
- Current local result: 109 offline tests pass on Node.js 22 or newer.
- PA03 CI workflow: `.github/workflows/pa03-quality-gate.yml`.
- Required-check request for the repository owner: <https://github.com/VVVu1511/AdvancedWeb/pull/8#issuecomment-7537311595>.
- Durable state adapter: `src/json-map-store.mjs`. It atomically stores groups, drafts, and shared plans and reloads them after restart.
- Session and application wiring: `src/session-api.mjs`, `src/application.mjs`, and `src/server.mjs`.
- Agent handoff contract: `docs/confirmation-contract.md`.

## Final release checklist

- Merge the real agent and connect its draft output through `docs/contracts.md` C6 and `docs/confirmation-contract.md`.
- Configure `JsonMapStore` for both draft and shared-plan files in the production runtime, on persistent storage supplied by the host.
- Set `PA3_INTEGRATION_MODULE` to the merged real scheduler and fixed validator integration.
- Verify all four test accounts on the public URL.
- Search delivered browser JavaScript for model keys and public environment variables.
- Record and link the walkthrough.
- Replace every `PENDING` value above.
- Run the full offline test suite, tag the exact commit `pa3`, and push the tag.
