# AI Travel Planner PA#5 contributor rules

Rules for anyone, person or assistant, who changes `PA05/`, which started as a copy of `PA04/` at `ee16c9e`. The PA#4 rules below still apply. Who owns which files is in [`TEAM_WORK_PLAN.md`](TEAM_WORK_PLAN.md), section 7; the seams between the workstreams are in [`docs/pa5-contracts.md`](docs/pa5-contracts.md).

- Add a route as a file in `src/features/` and a page as a file in `public/`. Do not edit another owner's file.
- Never put a member's name, email or user id in an event or a prompt.
- Never let a post, a review or a report reach the agent's prompt.
- Never write evidence that was not observed: every time, id and number in the documents comes from a log, a commit or a CI run.
- Never commit `ACCESS.md`, and never move the `pa5` tag once it is pushed.

## Stack

- Node.js 22, native `node:http`, and the built-in Node test runner.
- The planning agent calls Gemini (`gemini-3.5-flash-lite`, override with `ATP_MODEL`) from the server and the agent command only, over HTTPS (`src/gemini-model.mjs`); the model host is `generativelanguage.googleapis.com`. `ATP_PROVIDER=anthropic` with `ANTHROPIC_API_KEY` selects Claude (`claude-opus-5-5`, `@anthropic-ai/sdk`, host `api.anthropic.com`) instead.

## Commands

- `npm test` runs every test offline, with a fake model and no key.
- `npm start` starts the server.
- `npm run plan -- --data <folder> --requests <file> --out <folder>` is the agent command. It calls the real model and needs `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY` with `ATP_PROVIDER=anthropic`).
- `npm run plan:dev && npm run eval:dev`: the dev set. `plan:team`/`eval:team`, `plan:rain`/`eval:rain`, `plan:injection`/`eval:injection`/`check:injection`: the team's own requests.

## Conventions

- Read [the contracts](docs/contracts.md) and [the agent design](docs/agent.md) before you change a tool, the agent, the validator or money.
- Write the test first, in an earlier commit than the code or the same one. Each commit covers one part.
- A request of our own that a change handles is committed **before** that change.
- Changes to `main` go through reviewed PRs, merged with a merge commit, never squash or rebase. Never rebase, split or force-push a branch once it has commits: commit times and the test-first order are the evidence of criterion 3.
- Obtain explicit user approval before creating any new PR, and before any run that calls the real model.

## Never

- Never edit `travel-eval/eval.mjs`, the dev set or `shared-data/`, even to make a check pass. They stay byte for byte as published (`test/published-data.test.mjs`).
- Never change a copied data folder under `evals/` except in the one place its README names. Its test pins everything else to the published bytes.
- Never make the CI gate unable to fail: no `continue-on-error`, no `|| true`, no exit code left unchecked, never a `plans.jsonl` read back from the repository.
- Never loosen a validator rule or a test in the commit that makes a test or the gate green.
- Never filter places or interests by a word such as *budget*: the honest case must keep working (session 6, slide 26, last row).
- Never let the model work out money. Use no total or per-person cost from the model's output. Only `compute_cost` and `src/spending.mjs` add up money.
- Never read the user, the member or the group from the model's arguments in any tool. They come from the session.
- Never send free text that a business, a reviewer or a user wrote to the model. Places reach it as structured fields; interests only as tags from the vocabulary in `src/profiles.mjs`.
- Never put the model key in browser code, a log, a prompt or the repository. Never commit `marking.env`.
- Never share a draft that carries a limit warning, and never share a schedule before the user's Save and the backend validation.
- Never report `toolCalls` or `seconds` in `plans.jsonl` that differ from the tool log or the wall time.
- Never put names or email addresses in a prompt or a run log.
- Never make a real model call, or any network call outside `localhost`, in a unit or contract test.
- Never move the `pa3` or `pa4` tag once it is pushed.
