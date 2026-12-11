# PA#3 Railway deployment

Public URL: <https://web-production-d9a8b564.up.railway.app>

Railway project `advancedweb-pa3-23127081` runs service `web` from the PA03 Dockerfile. A 0.5 GB volume named `web-volume` is mounted at `/data`. The service uses one replica because `JsonMapStore` is a single-process file store.

## Runtime configuration

- `NODE_ENV=production`
- `PA3_STATE_DIR=/data`
- `PA3_INTEGRATION_MODULE=./src/team-integration.mjs`
- `PA3_WEATHER_FILE=shared-data/weather.json`, so idle Railway services can sleep without a background forecast request keeping them active
- `RAILWAY_RUN_UID=0`, because Railway mounts volumes as root
- `ANTHROPIC_API_KEY` is a sealed Railway variable set through stdin; it is absent from Git, logs and browser files

## Verified on 11/12/2026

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

The Railway Free service sleeps when idle and wakes on the next request. Keep the service, volume and sealed key until the PA#4 marks are released. To deploy a later reviewed commit from `PA03/`:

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
