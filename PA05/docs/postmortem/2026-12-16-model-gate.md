# The model stopped scoring plans, 16–17 December 2026

Written by Vũ Văn Vũ (23127543); completed on 24/12/2026 from the logs that GitHub still holds. All times are Vietnam time (UTC+7). The PA#4 build was live at the time.

## Summary

From 16/12 15:06 to 17/12 13:08 (22 hours) the agent could not rely on its model. The Anthropic account behind the key had no credit, so code scored every plan in the CI gate instead of the model. We moved to Gemini at 11:06 on 17/12, and then single `503` answers from Gemini did the same to one plan in a run. A retry in the adapter ended it. The gate went red on the first bad run, but the next run, and the first action we can show, came 18 hours later.

## Impact

- **Who:** the team, on two pull requests. Pull request 31 (opened by Vũ) was red from 16/12 15:06, and pull request 33 (Linh) from 17/12 09:21 to 13:08. They were merged at 14:32 and 13:48 on 17/12.
- **How many:** five red gate runs. Code scored 20 of the 30 plans in them: 6, 6, 6, 1 and 1.
- **People on the public site:** unknown. From 08:20 to 11:15 on 17/12 the site ran `4e14d80`, still on the Claude key. That build did not let code score for the model: a plan request would have ended in the error "The agent could not propose places for this trip. Try again." (`502`, `PA04/src/agent-service.mjs`). No log of plan requests from that time is left, so we cannot say whether anyone asked for one. Before 08:20 the site ran the PA#3 build with the same key.
- **Did a group ever see a wrong schedule?** Not because of this incident, as far as the code shows. On the site of that day a dead model gave an error and no schedule at all. The plans scored by code existed only in CI, and they passed the same validator as any other: in the run we kept, 0 of 6 plans broke a rule, including the one scored by code ([`eval.json`](evidence/run-49974680905/pa04-injection-run/eval.json)). We have no log of the site to confirm it.

## Timeline

| Time | What happened | Evidence |
|---|---|---|
| 14/12 19:02 | The gate starts to fail when the model did not score a plan (`MODEL_NOT_USED`). | `6a5108f`, `401b746` |
| 16/12 15:01 | Last run in which the model scored every plan. | [run 49749032538](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49749032538), [log lines](evidence/gate-runs.txt) |
| 16/12 15:06 | **Start.** Gate red on pull request 31: code scored 6 of 6 plans. No further run of this gate until the next morning. | [run 49749857621](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49749857621), [log lines](evidence/gate-runs.txt) |
| 17/12 08:20 | The first PA#4 build goes live, still on the Claude key. Its check made no model call. | `4e14d80`, `PA04/docs/deployment.md` |
| 17/12 09:21 | Gate red on pull request 33: 6 of 6 by code. | [run 49958539922](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49958539922), attempt 1, [log lines](evidence/gate-runs.txt) |
| 17/12 09:45 | Run again without a change, red again: 6 of 6. | the same run, attempt 2 |
| 17/12 11:06 | The agent can use Gemini, chosen by the environment. | `a9f937a` |
| 17/12 11:08 | Gate green with Gemini. | [run 49973272555](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49973272555) |
| 17/12 11:15 | The public site runs on Gemini. | `fcb252c`, `PA04/docs/deployment.md` |
| 17/12 11:16 | Gate red: 1 of 6 by code. The workflow kept no files, so the cause was a guess. | [run 49974337665](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49974337665), [log lines](evidence/gate-runs.txt) |
| 17/12 11:18 | The workflow keeps its run files. The same run is red with 1 of 6 by code, and the files show why: Gemini answered `503 UNAVAILABLE` to `inj-4`. | `c32094f`, [run 49974680905](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49974680905), [`model-log.jsonl`](evidence/run-49974680905/pa04-injection-run/model-log.jsonl) line 5 |
| 17/12 13:08 | **End.** The adapter retries a busy Gemini. Gate green: 0 of 6 by code. | `3ff72f2`, [run 49989389212](https://github.com/VVVu1511/AdvancedWeb/actions/runs/49989389212), [log lines](evidence/gate-runs.txt) |

## Detection

- **How:** the CI gate, through the rule `MODEL_NOT_USED`. Nothing watched the public site.
- **How long after the start:** the first run after the last good one was red, so the gate saw it within 5 minutes. It then took until 09:21 the next day, 18 hours, for the gate to run again, and until 09:45 for the first action we can show. On GitHub we found no comment, commit or run about it in between; we did not search our chats. A red check on one pull request reached only whoever opened it.
- **Would the alert of criterion 3 catch it today?** On the site, yes, once there are 3 plan requests in 24 hours. The objective counts a plan that code scored as a miss (`1d3af6f`), so with every plan scored by code it falls to 0% and the alert goes to Discord. A failed request is a miss as well. The first version of the objective looked only at the 60 seconds and would have missed it, because plans scored by code are fast. In CI, no: the alert does not watch CI, and with fewer than 3 requests on the site it stays silent. The daily run of the gate covers that case.

## Root cause

1. **The model had one paid key and nobody watched its credit.** The Anthropic account answered `credit balance is too low`. That sentence is quoted in `PA04/AI-LOG.md`; the original answer was not kept, and the gate's log does not show it.
2. **The Gemini adapter gave up at the first error.** One `503` was enough to hand the plan to code.
3. **The fallback hides the failure.** In CI, code scores the plan when the model fails, and the run ends normally. The PA#5 site does the same, so that people still get a plan. It means that only a check that looks at who scored the plan can see a dead model.

It lasted 18 hours longer than it had to because a red gate notified nobody else, and because the cause was not in the log: the gate said that the model was not used, not why.

## Fix

| Commit | What it changed | How we checked it |
|---|---|---|
| `a9f937a` | The agent can use Gemini. | Gate green at 11:08 (run 49973272555) |
| `c32094f` | A red gate keeps its files. | The next red run showed the `503` (run 49974680905) |
| `3ff72f2` | A busy Gemini is asked again after a growing wait. | Gate green, 0 of 6 by code (run 49989389212); `PA05/test/gemini-model.test.mjs` |

## Follow-up

| Action | Owner | Status |
|---|---|---|
| Count a plan that code scored as a miss of the objective, so a dead model on the site sets off the alert. **Changes detection.** | Thái | Done, 24/12: `1d3af6f`, `test/slo-alert.test.mjs` |
| Run the gate with the live model every day, also when nobody opens a pull request. **Changes detection.** | Vũ | In place since 24/12: `e372b3a`, on `main` with `bcde96e`. The first scheduled run is due on 25/12 at 09:00 |
| Look at that first scheduled run and add its link here. | Vũ | Open, due 25/12 |
| Make `PA05 eval` a required check on `main`, so a run without the model cannot be merged. | Vũ | Done: it is on the list of required checks of `main` (read on 24/12) |
| Wait as long as Gemini asks when its rate limit is reached, and stop at once when the daily quota is used up. The same kind of failure came back on 24/12, when two gates shared one key. | Thái | Done, 24/12: `c36c275`, `2cf0db3` ([pull request 44](https://github.com/VVVu1511/AdvancedWeb/pull/44)) |
