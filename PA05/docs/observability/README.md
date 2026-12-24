# What the deployment logged on 24/12/2026

Owner: Thái (criterion 3). Copied from <https://advancedweb-production.up.railway.app/ops.html>, which ran commit `f9aa620` (the repository's deployment record of 11:51). Times are Vietnam time; the log lines are in UTC.

- [`events-2026-12-24.jsonl`](events-2026-12-24.jsonl): every line of `/ops/events` at 13:59, unchanged.
- [`dashboard-2026-12-24.jpg`](dashboard-2026-12-24.jpg) and [`trace-2026-12-24.jpg`](trace-2026-12-24.jpg): the dashboard and one trace, at the same time.
- [`discord-2026-12-24.webp`](discord-2026-12-24.webp): the alert in the team's Discord channel.
- [`group-run-2026-12-24.jsonl`](group-run-2026-12-24.jsonl): every line of a group plan, at 14:06.

## The alert fired: a rehearsal

The objective was then a plan within 60 seconds for 90% of requests. For this rehearsal the team set `ATP_SLO_SECONDS=1`, so real plans of about 4 seconds counted as too slow. The incident is staged; the requests, the alert and its delivery are real.

| Request | Plan | Agent time | Within 1 s |
|---|---|---:|---|
| 13:38:52 | `af3952cc-8d17-4d5c-b795-816f1394fd85` | 0.12 s, scored by code | yes |
| 13:58:15 | `4bf081c4-7c56-4561-a3a4-daddf73140cd` | 4.07 s | no |
| 13:58:26 | `5ac2c4a7-146e-4dd9-bee9-e493001af158` | 4.43 s | no |

With the third request the share was 1 of 3. `alert.fired` is logged at 13:58:31.293 and `alert.sent` at 13:58:31.691, with status 204 from Discord. The message in the channel carries the same run id and the same time, `2026-12-24T06:58:31.293Z`.

## What one plan cost

Plan `5ac2c4a7…`, one person and one day: one call of `gemini-3.5-flash-lite` with 1,962 input and 764 output tokens, $0.0025 at list price. The key is on the free tier, so nothing is billed. The three requests above together: $0.0049 of the $5 monthly cap.

Plan `b54ca6d0-98c2-46fd-9e0c-938171ca3790`, for the group of four over two days: 2,635 input and 808 output tokens, $0.0028. Gemini first answered `503`; the retry two seconds later worked, and the plan took 7.0 s.

## What the first request showed

The first request got a plan, but not from the model: Google answered `404` because it no longer serves `gemini-2.5-flash` to new keys. The code scored the places and the page said so. `ATP_MODEL` was then set on the deployment, and the default model was changed in `c60a83c`.

The objective counted that request as good, since a plan came back in time. That was a hole: the page gives the model up at 45 seconds, so with the model down every plan would have been "good" and the alert silent. Since the change of 24/12 a plan scored by code is a miss. By the new rule these three requests are 0 of 3 within 1 second, where the log above says 1 of 3.

## Parts 5, 8 and 10, tried on the deployment the same day

- **Holiday:** both plans for 1 January 2027 name New Year's Day and the 15 more minutes before each ride.
- **Rain:** plan `4bf081c4…`, for 26 December, names likely rain from 17:00 to 18:00, from the live forecast. The sample rain of 31 December was not tried: the 7-day forecast reaches it from 25 December.
- **Report:** a stop of plan `5ac2c4a7…` was reported as closed. It is in the report list with a link to the run, whose log has `problem.reported` at 13:58:57.
- **Companions:** two accounts opted in, and the model scored the match 50 ("Both share an interest in cafe."). After a block the person left the list; undoing it brought them back. Reporting a person was not tried on the deployment; `test/companions.test.mjs` covers it.
- **Access:** a member's account got `403` for the dashboard and `404` for another person's run and private plan.
