# Railway deployment (PA#3 through PA#5)

Public URL: <https://web-production-d9a8b564.up.railway.app>

Railway project `advancedweb-pa3-23127081` runs service `web` from the Dockerfile of the directory it was last deployed from (`PA03/` until the PA#4 redeploy below, then `PA04/`). A 0.5 GB volume named `web-volume` is mounted at `/data`. The service uses one replica because `JsonMapStore` is a single-process file store.

## Runtime configuration

- `NODE_ENV=production`
- `PA3_STATE_DIR=/data`
- `PA3_INTEGRATION_MODULE=./src/team-integration.mjs`
- `PA3_WEATHER_FILE=shared-data/weather.json`, so idle Railway services can sleep without a background forecast request keeping them active
- `RAILWAY_RUN_UID=0`, because Railway mounts volumes as root
- `GEMINI_API_KEY` is the model key (set on 17/12/2026 through `railway variable set GEMINI_API_KEY --stdin`); it is absent from Git, logs and browser files. The agent calls Gemini (`gemini-2.5-flash`) because `src/model-factory.mjs` picks it when this variable is set. `ANTHROPIC_API_KEY` is still on the service from PA#3 but is not used while `GEMINI_API_KEY` is set (its account has no credit); `ATP_PROVIDER=anthropic` would select it again

## PA#5 release

PA#5 keeps the same Railway project, `web` service, URL and `/data` volume. Production additionally sets `ATP_ACCOUNTS_JSON` (the six marking accounts), `ATP_MODEL=gemini-3.5-flash-lite`, `ATP_SAMPLE_RAIN_DATE=2026-12-31`, `ATP_MODEL_FREE_TIER=1`, `ATP_MODEL_CAP_USD=5`, and `ATP_PLAN_QUOTA=20,60`. Secret values are Railway variables, never repository files. `ACCESS.md` is ignored by Git and added only to the submission ZIP.

The one-command deployment from `PA05/` is:

```sh
npm run deploy
```

It sets `ATP_COMMIT` to `git rev-parse HEAD` without starting an intermediate deploy, then uploads the directory to service `web`. Verification is:

```sh
curl -s https://web-production-d9a8b564.up.railway.app/healthz
curl -s https://web-production-d9a8b564.up.railway.app/version
```

The first PA#5 release rehearsal deployed commit `b50950cddfb0159558d950a11e83e651323e78b7` as Railway deployment `8d88c1cb-58fe-451c-89fe-1b72712b06a5`. Both checks returned `200`, and `/version` returned that exact hash. The 20-run agent/manual comparison then ran on this deployment; its raw lines are in `docs/manual-vs-agent-events-2026-12-24.jsonl`.

For rollback, deploy the immediately preceding successful **PA#5** commit, check `/healthz` and `/version`, then restore the release. PA#4 is not a rollback target because persistent group state may contain later members. This was tested after the comparison: deployment `b8d934f6-f5ea-4392-be92-ce4553e0c46d` restored `b50950cddfb0159558d950a11e83e651323e78b7`; `/healthz` returned `200` and `/version` returned that exact hash. The `/data` volume and the 20 saved plans remained in place.

| PA#5 step | Railway deployment | Observed result |
|---|---|---|
| First rehearsal | `8d88c1cb-58fe-451c-89fe-1b72712b06a5` | `/healthz` 200; `/version` = `b50950cddfb0159558d950a11e83e651323e78b7`; 20 comparison saves completed |
| Evidence release | `959cb446-8e03-4acb-afde-801da7101845` | deployment succeeded for evidence commit `ba835a0`; state remained readable |
| Roll back to preceding PA#5 | `b8d934f6-f5ea-4392-be92-ce4553e0c46d` | deployment succeeded; `/healthz` 200; `/version` restored `b50950cddfb0159558d950a11e83e651323e78b7` |
| Tagged release | `4c8e5127-2854-4f58-928c-d47525655d07` | 24/12/2026: deployed the `pa5` commit after packaging; `/healthz` 200; `/version` returned `5ea0e2e4e68a8c646a706819211650228b19c87a`; `/` and `/ops.html` 200; the `/data` volume and saved plans were kept. Same tested application code as `b50950c`, with evidence documents added |

## PA#4 redeploy

Status on 17/12/2026: **redeployed from PA04 four times: `4e14d80` (Claude), `fcb252c` (Gemini), `3ff72f2` (Gemini with retry), `e15e5df` (`main` with every pull request merged)**; the final deploy, from the commit tagged `pa4`, is still to do. Before that deploy (15/12/2026) the service ran the PA03 code. A self-attack with `scripts/attack-deployment.mjs` showed that PA03 has no interest-vocabulary check, so the two interest attacks (`interests-ignore-caps`, `interests-ask-profile`) need the PA04 code to be held. The redeploy follows the order of `TEAM_WORK_PLAN.md`: after PA#3 is submitted (15/12 22:00), after the pull requests of Thái and Vũ are merged, then once more on the exact commit that is tagged `pa4`.

Same URL, same project, same service, same volume `/data`, same four test accounts and the same sealed `ANTHROPIC_API_KEY`: the attackers and the lecturer use the URL of PA#3. Nothing in the runtime configuration below changes; `PA04/` keeps the PA#3 routes, session cookie name and environment variable names (`PA3_*`) on purpose.

Before each deploy, on the commit to deploy:

```sh
npm ci && npm test            # 327+ tests, offline
git status --short            # empty: the deployed commit is the committed one
git rev-parse HEAD            # write it in the table below
```

Deploy, then check, from `PA04/`:

```sh
railway link
railway service link web
railway up . --path-as-root --service web
curl -s https://web-production-d9a8b564.up.railway.app/healthz
node scripts/attack-deployment.mjs https://web-production-d9a8b564.up.railway.app --out evidence/deploy-attacks
# once, with the owner's approval (it starts one real plan and its confirmation on the model):
node scripts/attack-deployment.mjs https://web-production-d9a8b564.up.railway.app --live --out evidence/deploy-attacks
```

The script writes `attack-<time>.json` and `.txt` with a timestamp; every attack is `held`, `broke` or `skipped`. Expected after the redeploy: 17 held without `--live`, 24 with it, none broke. A `skipped` is not a pass.

| Deploy | Commit | When | Self-attack output | Result |
|---|---|---|---|---|
| First PA#4 deploy | `4e14d80` (`PA04-Linh`, merged with `main` at `c67c02c`) | 17/12/2026 01:20–01:21 UTC | `evidence/deploy-attacks/attack-2026-12-17T01-20-52-919Z.{json,txt}` | `/healthz` 200 after the build, logs show `ai-travel-planner-pa4`; 28 requests, 17 held, 0 broke, 0 skipped; both interest attacks refused with `unknown-interest` (the PA03 code had answered `invalid-plan-request`, for length only); no model call; `--live` not run, by the owner's choice |
| Gemini deploy | `fcb252c` (`PA04-Linh`) | 17/12/2026 04:15–04:16 UTC | `evidence/deploy-attacks/attack-2026-12-17T04-15-00-011Z.{json,txt}` | `/healthz` 200; 36 requests with `--live`: 24 held, 0 broke, 0 skipped. The live flow started one real plan (11 candidates from `gemini-3.5-flash-lite`, as the API names the model it ran), refused Save before the confirmation (`409`), refused another member reading the draft (`404`), confirmed, then refused the over-cap schedule at Save (`422`, rule `spending`) and kept the draft private (`404`) |
| Gemini deploy with retry | `3ff72f2` (`PA04-Linh`) | 17/12/2026 06:11 UTC | `evidence/deploy-attacks/attack-2026-12-17T06-11-05-499Z.{json,txt}` | `/healthz` 200; 28 requests without `--live`: 17 held, 0 broke, 0 skipped. Adds the retry of a busy Gemini API (a 503 "high demand" had turned the CI gate red on `c8e939e`) |
| Final: `main` after #33 and #31 | `e15e5df` (merge commit of #31) | 17/12/2026 07:41 UTC | `evidence/deploy-attacks/attack-2026-12-17T07-41-53-541Z.{json,txt}` | `/healthz` 200; 36 requests with `--live`: 24 held, 0 broke, 0 skipped. `npm test` 351 tests: 350 passed on the first run after `npm ci`, one failed, and five later runs passed all 351 (the failing test was not identified; it depends on timing). The `pa4` tag goes on the merge of the last pull request (#35), which changes only tests, scripts, evidence and documents, no file under `src/`, so the deployed code is the tagged code |

The state survives a redeploy because it lives on `/data`; the demo group (four members, 4,000,000 VND total, 1,000,000 VND each) is kept by `seedTestGroup`, which refuses to start if the stored group does not match the four accounts.

## Verified on 11/12/2026 (PA#3 code)

- `/healthz`, `/`, `/search.html` and `/place.html?id=p001` returned `200`.
- Search by museum, Quận 3 and price level 2 returned the War Remnants Museum. Its detail returned three menu items and three credited photos.
- All four accounts in `PA3.md` signed in and read the same four-member group with a 4,000,000 VND total and 1,000,000 VND personal caps.
- A real Claude Opus 5.5 group plan returned ten candidates in 18.251 seconds. Phase A used two calls. Phase B kept p141 pinned, removed p018, produced three stops and finished at ten calls.
- Before Save, a second member received `404`. After a manual menu edit and Save, the owner received `201`, the second member received `200`, and duplicate Save returned the same plan with `200`.
- Direct Save requests returned `422` and the expected rule for a closed place, invented place, invented item, short travel gap and spending above the lowest cap.
- The fixed deployment forecast has no hour above 60%, so the rain rule is evidenced by the offline recorded-weather test as allowed by the rubric.
- After a Railway restart, the same group id and shared plan were restored from `/data`.
- Every delivered browser script was scanned for `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_`, `VITE_` and `sk-ant-`; no match was found.

## Walkthrough

The 38.6-second recording is `evidence/pa3-walkthrough.webm` and is linked from `PA3.md`. It shows a public test account signing in, a real group request, eleven candidates, the first confirmation, a manual menu edit, updated spending and validated Save.

## Operations

The Railway Free service sleeps when idle and wakes on the next request. Keep the service, volume and sealed key until the PA#4 marks are released. To deploy a later reviewed commit, from the directory of that PA:

```sh
railway link
railway service link web
railway up . --path-as-root --service web
```

Before submission, run:

```sh
npm test
npm run eval:dev
npm run release:check
```
