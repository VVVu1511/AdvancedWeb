# The planning agent, its tools and the agent command (T1–T4)

Owner: Thái. Status: 09/12/2026. Contracts it relies on: [`contracts.md`](contracts.md) C1–C10.

## Design

The agent follows the design the brief allows in section 5, which the rubric (criterion 2) accepts for full marks: **code calls the seven tools in a fixed order, and the model does the judgement**. The model scores and proposes places, builds the schedule as JSON, and repairs it when the validator refuses it. It never reads the data directly and never adds up money.

Why this design:

- Each run fits the limits with room to spare: at most 11 tool calls of the 12 allowed (table below).
- Every tool call is plain, deterministic code, so each one is unit-tested with a fake model and no network.
- The model's output is always checked in code (schema, ids, ranges) before anything uses it.

| Phase | Step | Tool calls |
| --- | --- | --- |
| A, candidates | `get_profile` → `search_places` (members' and request interests, open during the day window) → `get_menu` (all found places) → model **score** | 3 |
| *(user confirms: remove or pin)* | | |
| B, schedule | `get_travel_time` (confirmed places and start) → `get_weather` → model **schedule** → `compute_cost` + `validate_plan` | 4 |
| B, repair (at most 2) | model **repair** → `compute_cost` + `validate_plan` | 2 each |
| **Most per run** | | **11** |

A schedule with the wrong shape (an unknown field, a single `itemId`, a total written by the model) is refused by the schema check (C3) before any tool runs, and counts as a repair round.

## Modules

| Module | What it does | Tests |
| --- | --- | --- |
| `src/profiles.mjs`, `data/profiles.json` | Member profiles: interests and visited places only. Four demo members, `demo-member-1` to `demo-member-4`. | `test/profiles.test.mjs` |
| `src/agent-tools.mjs` | The seven tools, with strict argument checks. | `test/agent-tools.test.mjs` |
| `src/agent.mjs`, `src/agent-prompts.mjs` | Both phases, the repair loop and the three limits. | `test/agent.test.mjs` |
| `src/claude-model.mjs` | The real model call, on the server only. | `test/claude-model.test.mjs` |
| `src/plan-cli.mjs`, `bin/plan.mjs` | The agent command. | `test/plan-cli.test.mjs` |

## The seven tools

`tools.call(name, args, ctx)` returns `{ ok: true, result }` or `{ ok: false, error: { code, detail } }` (`invalid-arguments`, `forbidden`, `unknown-tool`). `ctx` is `{ userId, groupId, budget }`, built by the server from the verified session (C7). Every `args` object is strict: an injected `userId`, `groupId`, `budget` or total is refused, not ignored.

| Tool | Arguments | Result |
| --- | --- | --- |
| `get_profile` | none | `members: [{ member: 1, interests, visitedPlaceIds }]`, for the session's group (or the user alone). Numbered, never ids or names. A user outside the group gets `forbidden`. |
| `search_places` | `category`, `district`, `priceLevelMax`, `interests`, `openAt`, `openOn: { dates, from, to }`, `limit` (≤ 30) | Eligible places only, best interest match first, with weekly hours and, for `openOn`, the concrete openings in Vietnam time. District matching ignores case and Vietnamese marks: `"1"` is Quận 1, `"thu duc"` is all three Thủ Đức names. |
| `get_menu` | `placeIds` (1–20) | Items with `itemId`, `name`, `kind`, `priceVnd`. |
| `get_travel_time` | `placeIds` (2–13) | `minutes[i][j]` from `placeIds[i]` to `placeIds[j]`, in that direction. |
| `get_weather` | `dates` (1–3) | Hourly `rainProbability` (0–1) in Vietnam time, the holidays on those dates, the hours with no forecast, the 0.6 threshold. |
| `compute_cost` | `stops` (C3) | `computeSpending` (C2) with the **session** budget: per stop, per person, group, limits, issues. |
| `validate_plan` | `stops` (C3) | The schema check, then the backend validator (C10) with the session budget: `{ valid, issues }`. |

## Limits and the red warning

The limits are in `AGENT_LIMITS`: **2 repair rounds, 12 tool calls, 90 seconds**. They are counted in one run record across both phases (C6):

```js
run = { toolCalls, repairRounds, elapsedMs, limitHit, modelCalls, inputTokens, outputTokens }
```

- **Tool calls.** A call past the twelfth is never made. Before a repair, the agent checks that the two calls it needs are still available.
- **Repair rounds.** After two repairs, a schedule that still breaks a rule stops the run.
- **Time.** Agent time is counted from the start of phase A, across both phases. The time the user spends confirming is not counted. A model call still running when the time is up is aborted.

When a limit is reached, the agent returns the **best draft** (the right shape, fewest issues) with `warning: { rule: 'limit-warning', limit, detail }`. The UI shows that warning in red, and Save must refuse any draft whose `run.limitHit` is set (C6). Each limit has its own test in `test/agent.test.mjs`, with a fake model and no network.

## Integration for the confirmation API (Linh)

```js
const agent = createAgent({ tools, model: createClaudeModel(), onToolCall, onModelCall });
const proposal = await agent.proposeCandidates({ ctx, request });
// store proposal.candidates, proposal.memo and proposal.run on the draft, on the server
const built = await agent.buildSchedule({ ctx, request, candidates, memo, run, pinnedPlaceIds, removedPlaceIds });
// store built.schedule, built.spending, built.issues, built.warning and built.run on the draft
```

- `memo` and `run` come from the server's own draft, never from the client.
- `AgentError` (`model-failed`, `model-output-invalid`, `invalid-selection`, `tool-…`) is a server failure (`502`). A limit is **not** an error: it is a draft with a warning.
- `built.spending` is what the review screen shows (C2). Never compute money in the API or the UI.

## The real model

- **Model:** Claude Opus 5.5 (`claude-opus-5-5`), through the official Anthropic SDK (`@anthropic-ai/sdk`). Override it with the `ATP_MODEL` environment variable or `--model`.
- **Output:** each call asks for JSON that matches the task's schema (`output_config.format`), at `effort: "medium"`, with server-side refusal fallbacks.
- **Key:** `ANTHROPIC_API_KEY`, read by the SDK on the server, at the first call. It is never in the browser, a log, a prompt or the repository.
- **Prompts:** they contain only numbered members with their interests and visited places, and checked places. `test/agent.test.mjs` and `test/plan-cli.test.mjs` check that no user id, group id or email reaches a prompt.

**Cost of one plan.** Claude Opus 5.5 costs $4 per million input tokens and $20 per million output tokens. A plan makes 2 model calls (score, schedule), plus one per repair. A smoke run on the published data had prompts of about 22,000 characters, so the estimate is about 14,000 input and 4,000 output tokens per plan: 14,000 × $4/M + 4,000 × $20/M = $0.056 + $0.080 ≈ **$0.14 per plan**. This is an estimate. The committed run's `summary.json` gives the measured figure, with the same arithmetic, and that figure goes in `README.md` and `AI-LOG.md`.

## The agent command

```bash
npm run plan -- --data <data folder> --requests <requests.jsonl> --out <output folder> [--weather <file>] [--model <id>]
npm run plan:team   # the six team requests in runs/team/
```

- **Input:** one JSON object per line: `{ id, request, members: [{ interests, visitedPlaceIds }], confirm?: { pinnedPlaceIds, removedPlaceIds } }`.
  - `request` is a C8 trip request. A group budget has one cap per member.
  - `confirm` stands in for the user's first confirmation. Without it, every proposed place is kept.
- **Weather:** read from `<data>/weather.json`, or `--weather`. Never from the live forecast, so the run repeats offline. With no file, every hour is unknown, and the summary says so.
- **Output:**
  - `plans.jsonl`: per request, the status, candidates, confirmation, schedule, spending, issues, warning, `toolCalls`, `repairRounds`, `seconds`, `limitHit` and token counts.
  - `tool-log.jsonl`: one line per tool call, as the agent made it. Its count per request always equals `toolCalls` (no `TOOL_COUNT_MISMATCH`).
  - `model-log.jsonl`: each prompt and answer.
  - `summary.json`: the totals, and the cost per plan with its arithmetic.
- **Team requests** (`runs/team/requests.jsonl`, 6 lines), as rubric criterion 5 asks:
  - a group of four with different caps;
  - museums on a Monday, when seven places are closed;
  - an outdoor trip on a rainy afternoon (`runs/team/weather.json` has rain above 0.6 on 20/12 from 14:00);
  - two days;
  - a tight individual budget;
  - a trip with a start place.

## Not done yet

1. **Install the SDK.** `cd PA03 && npm install @anthropic-ai/sdk`. This adds the dependency and the lock file. The unit tests do not need it.
2. **Vũ's validator.** `src/plan-validator.mjs` must export `createPlanValidator({ data, weather })` (C10). Until it does, the command stops with a clear message instead of validating with a substitute.
3. **The real run.** Set the key in the shell, run `npm run plan:team` and commit `runs/team/output/`, then put the cost from `summary.json` in `README.md` and `AI-LOG.md`.
4. **`eval.mjs`.** When it is published, adapt the request and output formats and run it on the dev set (C5).
