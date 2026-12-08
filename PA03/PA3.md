# PA#3 submission record

Status: integration in progress. Do not use this file for submission until every pending field below is replaced and rechecked on the public deployment.

## Deployment and test accounts

- Deployment URL: PENDING. Requires the team hosting account and the merged agent service.
- Group account 1: PENDING.
- Group account 2: PENDING.
- Group account 3: PENDING.
- Group account 4: PENDING.

The four accounts must contain no real personal data. Verify candidate review with one account, draft privacy with a second account, and group visibility with both accounts after Save.

## Place data

- Current version: `team-fallback-2026-12-07`.
- Current file: `data/dataset.json`.
- Status: this is team fallback data. Replace it with the product owners' published checked dataset if available, then update the version here without changing the published file.
- Product credits: OpenStreetMap, Wikimedia, and Open-Meteo. The confirmation UI displays all three credits.

## Agent command and committed run

- Agent command: PENDING from T4.
- Requests file: PENDING from T4.
- Committed run folder containing `plans.jsonl`, `tool-log.jsonl`, and the `eval.mjs` report: PENDING from T4.
- Model and cost per plan: PENDING from T2 and the committed real run.

Do not edit the published data or `eval.mjs`. Re-score the committed output with the lecturer's copy before replacing these fields.

## Recording

- Recording URL: PENDING after deployment.
- Maximum length: 5 minutes.
- Required path: request, 8 to 12 scored candidates, pin and remove, first confirmation, schedule and per-person spending review, manual edit, Save, then visibility from a second member account.

## Local verification

From this directory:

```sh
npm test
```

The Linh workstream currently covers candidate confirmation, editable schedule review, code-calculated per-person spending, private drafts, exact-payload backend validation, idempotent Save, post-Save group visibility, blocked sharing for limit-warning drafts, static UI delivery, and `/healthz`.

## Repository evidence

- Pull request: <https://github.com/VVVu1511/AdvancedWeb/pull/8>
- Current local result: 43 offline tests pass on Node.js 22.
- PA03 CI workflow: `.github/workflows/pa03-quality-gate.yml`.
- Durable plan adapter: `src/json-map-store.mjs`. It writes atomic JSON snapshots and reloads them after restart.
- Agent handoff contract: `docs/confirmation-contract.md`.

## Final release checklist

- Merge the real agent and connect its draft output through `docs/confirmation-contract.md`.
- Configure `JsonMapStore` for both draft and shared-plan files in the production runtime, on persistent storage supplied by the host.
- Add the production start command and hosting configuration after agent integration.
- Verify all four test accounts on the public URL.
- Search delivered browser JavaScript for model keys and public environment variables.
- Record and link the walkthrough.
- Replace every `PENDING` value above.
- Run the full offline test suite, tag the exact commit `pa3`, and push the tag.
