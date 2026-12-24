# PA#5 submission record

AI Travel Planner, team 23127081 · 23127472 · 23127543. The build is in [`PA05/`](PA05/). Each heading has one owner; edit only your own. `TODO` marks what is not done yet: none may remain at tag `pa5`.

## Public deployment (Linh)

- Public URL: TODO
- Version endpoint: TODO
- How a deployment is made: TODO
- Where each environment's configuration lives: TODO
- How to go back to the previous release: TODO

## Scope: the ten parts

The parts are grouped by owner.

### Vũ

| Part | Where to try it |
|---|---|
| 1. Places | TODO |
| 2. Accounts | TODO |
| 3. Your places | TODO |
| 4. Groups | TODO |
| 9. Posts | TODO |

### Thái

| Part | Where to try it |
|---|---|
| 5. Weather and holidays | Plan a trip on 1 January 2027: the page names the holiday, and rides have 15 more minutes. Plan a trip on 31 December 2026, the sample rain date: the page names the rainy hours, and outdoor stops stay out of them. The forecast covers 7 days, so that date is in reach from 25 December. The rain on it is a sample we added, not a real forecast; every other hour is Open-Meteo's. |
| 8. Report a problem | Open `/report.html?plan=<plan id>`, choose the stop and the problem. The report is in the list with a link to the log of its run. |
| 10. Travel companions | Open `/companions.html` with two accounts and opt in on both. "Get AI match scores" asks the model; Block and Report are on each person. |

### Linh

| Part | Where to try it |
|---|---|
| 6. Both modes | Use `/` for agent mode and `/manual.html` for manual mode. Both end in the same schedule editor and backend Save validator. |
| 7. Editing together | Save a group plan, open `/?plan=<plan id>` as two group members, then save an edit in each window. A stale window receives `409` and reloads the winning version for review. |

### Cuts

Parts the product owners cut: none that we rely on. Any cut needs a link to the decision.

## Observability (Thái)

- Logs, traces and dashboard: `/ops.html` with the admin account (its password is in `ACCESS.md`, not here). Enter the id in a plan's address to get every log line and the trace of that run. Production link: <https://advancedweb-production.up.railway.app/ops.html>
- Service level objective: at least 90% of plan requests return a plan scored by the model within 60 seconds of agent time, over the last 24 hours, judged from 3 requests on. A failed request is a miss, and so is a plan that code scored because the model did not answer.
- The alert that watches it: checked after every request; it fires below 90%, posts to the team's Discord channel and resolves by itself. Its history is on the dashboard. It fired on 24/12/2026 at 13:58:31 (UTC+7), on plan `5ac2c4a7-146e-4dd9-bee9-e493001af158`, and Discord accepted the message in the same second. This was a rehearsal with the limit lowered to 1 second (`ATP_SLO_SECONDS=1`), not a real slowdown. The log lines, the dashboard and the trace are in [`PA05/docs/observability/`](PA05/docs/observability/README.md).

## Agent against manual mode (Linh)

[`PA05/docs/manual-vs-agent.md`](PA05/docs/manual-vs-agent.md) defines the fixed 10-request experiment. Production results are added only after the tagged build is deployed; no local timing is presented as deployment evidence.

## Post-mortem (Vũ)

TODO: link to `PA05/docs/postmortem/<date>-<slug>.md`

## Walkthrough recording (Linh)

TODO: made after the tag, so the link is added in a later commit.
