# What the deployment logged on 24/12/2026

Owner: Thái (criterion 3). Copied from <https://advancedweb-production.up.railway.app/ops.html>, which ran commit `f9aa620` with `ATP_MODEL=gemini-3.5-flash-lite`. Times are Vietnam time; the log lines are in UTC.

- [`events-2026-12-24.jsonl`](events-2026-12-24.jsonl): every line of `/ops/events` at 13:59, unchanged.
- [`dashboard-2026-12-24.jpg`](dashboard-2026-12-24.jpg) and [`trace-2026-12-24.jpg`](trace-2026-12-24.jpg): the dashboard and one trace, at the same time.

## The alert fired: a rehearsal

The objective is a plan within 60 seconds for 90% of requests. For this rehearsal the team set `ATP_SLO_SECONDS=1`, so real plans of about 4 seconds counted as too slow. The incident is staged; the requests, the alert and its delivery are real.

| Request | Plan | Agent time | Within 1 s |
|---|---|---:|---|
| 13:38:52 | `af3952cc-8d17-4d5c-b795-816f1394fd85` | 0.12 s, scored by code | yes |
| 13:58:15 | `4bf081c4-7c56-4561-a3a4-daddf73140cd` | 4.07 s | no |
| 13:58:26 | `5ac2c4a7-146e-4dd9-bee9-e493001af158` | 4.43 s | no |

With the third request the share was 1 of 3. `alert.fired` is logged at 13:58:31.293 and `alert.sent` at 13:58:31.691, with status 204 from Discord.

## What one plan cost

Plan `5ac2c4a7…`, one person and one day: one call of `gemini-3.5-flash-lite` with 1,962 input and 764 output tokens, $0.0025 at list price. The key is on the free tier, so nothing is billed. All three requests together: $0.0049 of the $5 monthly cap.

## What the first request showed

The first request got a plan, but not from the model: Google answered `404` because it no longer serves `gemini-2.5-flash` to new keys. The code scored the places and the page said so. `ATP_MODEL` was then set on the deployment, and the default model was changed in `c60a83c`.

The objective counted that request as good, since a plan came back in time. A broken model therefore shows in "Model errors and timeouts" and "Plans scored by code" on the dashboard, but does not set off the alert.
