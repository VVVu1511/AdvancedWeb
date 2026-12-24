# PA#5 submission record

AI Travel Planner, team 23127081 · 23127472 · 23127543. The build is in [`PA05/`](PA05/). Each heading has one owner; edit only your own. `TODO` marks what is not done yet: none may remain at tag `pa5`.

## Public deployment (Linh)

- Public URL: <https://web-production-d9a8b564.up.railway.app>
- Version endpoint: <https://web-production-d9a8b564.up.railway.app/version>; its `commit` is checked against `git rev-parse pa5^{commit}`.
- How a deployment is made: from `PA05/`, `npm run deploy` stamps `ATP_COMMIT` with `git rev-parse HEAD` and runs `railway up` for the linked `web` service.
- Where each environment's configuration lives: local public accounts are in `PA05/config/test-accounts.json`; non-secret defaults are in `PA05/.env.example`; production values and secrets are Railway variables; persistent state is the `web-volume` mounted at `/data`. Marking credentials are in `ACCESS.md`, included in the ZIP but ignored by Git.
- How to go back to the previous release: deploy the preceding successful PA05 commit without changing `/data`; the release rehearsal restored `b50950c…`, verified `/healthz` and `/version`, and kept the saved plans. Exact deployment ids are in `PA05/docs/deployment.md`; the tagged build is restored after packaging.

## Scope: the ten parts

The parts are grouped by owner.

### Vũ

| Part | Where to try it |
|---|---|
| 1. Places | Open `/search.html` and choose a place, or open `/place.html?id=p001`: description, photos with credits, a map with a pin, opening hours, and the menu with prices. |
| 2. Accounts | Sign in with an account from `ACCESS.md`, open `/profile.html`, tick interests and save. Reload the page: they are kept, and the next plan uses them. |
| 3. Your places | Open `/my-places.html`: add a place you want to go to, check in to it, and see it on the map of your visits. For a review, open a place you have not checked in to, such as `/place.html?id=p002`, and send one: it is refused. Press "Check in" and send it again: it is accepted. |
| 4. Groups | Open `/groups.html`, create a group with a total, and show its invite link. Open the link with a second account and join. Each member then sets their own cap. |
| 9. Posts | Open `/posts.html` and post a moment: every signed-in account sees it, and can like it and comment. With the business account post a promotion: it waits. With the admin account press Approve: everyone sees it. |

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

[`PA05/docs/manual-vs-agent.md`](PA05/docs/manual-vs-agent.md) reports the fixed 10-request production experiment: 20 saved plans, raw log lines, a 4,749.5 ms agent median, a 1,592.5 ms manual median, and a 2.98× ratio.

## Post-mortem (Vũ)

[`PA05/docs/postmortem/2026-12-16-model-gate.md`](PA05/docs/postmortem/2026-12-16-model-gate.md): the model stopped scoring plans for 22 hours on 16 and 17 December 2026.

## Walkthrough recording (Linh)

TODO: made after the tag, so the link is added in a later commit.
