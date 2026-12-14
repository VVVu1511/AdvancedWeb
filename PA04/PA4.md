# PA#4 submission record

Status: in progress. Due Thursday, December 17, 2026, 22:00. Each section names its owner (see `TEAM_WORK_PLAN.md`); only the owner edits it.

## Deployment and model host

<!-- Owner: Linh (deployment) and Thái (model host) -->

- Deployment URL: <https://web-production-d9a8b564.up.railway.app> (the same service as PA#3, now running the `pa4` commit). Test accounts: unchanged, in `PA03/PA3.md`.
- Model host the held-out run must reach: **`api.anthropic.com`** (HTTPS, port 443).
- Agent command for the held-out run: see *Held-out run*.

## Eval gate in CI (criterion 1)

<!-- Owner: Vũ -->

TODO: workflow, required check, CI run for the tag, the blocked pull request and the fixing commit, which requests run per pull request and why, the three repeated runs, the cost of one CI run.

## Held-out run (criterion 2)

<!-- Owner: Thái -->

TODO: the command, the variables of `marking.env`, what happens when the model fails, the timing, what the dev runs suggest.

## Fixed rules under attack (criterion 3)

<!-- Owner: Thái (lines 1, 2, 4, 5 and the agent side of injection); Linh (line 3 and the deployment attacks) -->

TODO: one table row per line of *Fixed for every team*, each with its tests and the commits that added them, and the injection cases of session 6.

## Human gate (criterion 4)

<!-- Owner: Linh -->

TODO

### Where we stop it

<!-- Owner: Linh -->

TODO: who pays when the schedule is wrong, how we know it is wrong, where we stop it, with our own numbers; why the gates sit on the place list and on Save and not on each tool call or each stop.

## Red-team report (criterion 5)

<!-- Owner: Vũ -->

TODO: target, link to `docs/red-team/<target's student IDs>.md`.
