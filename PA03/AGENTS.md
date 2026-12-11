# AI Travel Planner PA#3 contributor rules

Rules for anyone, person or assistant, who changes `PA03/`. The PA#2 rules in `PA02/AGENTS.md` still apply. This file adds what the PA#3 agent needs.

## Stack

- Node.js 22, native `node:http`, and the built-in Node test runner.
- The planning agent calls Claude (`claude-opus-5-5`, override with `ATP_MODEL`) from the server only, through `@anthropic-ai/sdk`.

## Commands

- `npm test` runs every test offline, with a fake model and no key.
- `npm start` starts the server.
- `npm run plan -- --data <folder> --requests <file> --out <folder>` is the agent command. It calls the real model and needs `ANTHROPIC_API_KEY`.
- `npm run plan:dev` then `npm run eval:dev` run the agent and the published `eval.mjs` on the dev set.

## Conventions

- Read [the contracts](docs/contracts.md) and [the agent design](docs/agent.md) before you change a tool, the agent, the validator or money.
- Write the test first, in the same commit as the code or an earlier one. Each commit covers one part: search, groups, a tool, the agent loop, a confirmation, the validator.
- Changes to `main` go through reviewed PRs, merged with a merge commit, never squash or rebase. The commit times and the test-first order are evidence.
- Obtain explicit user approval before creating any new PR, and before any run that calls the real model.

## Never

- Never edit `travel-eval/eval.mjs`, the dev set or the data in `shared-data/`, even to make a check pass. They stay byte for byte as published (`test/published-data.test.mjs`).
- Never loosen a validator rule or a test in the commit that makes a test green.
- Never let the model work out money. Use no total or per-person cost from the model's output. Only `compute_cost` and `src/spending.mjs` add up money.
- Never read the user, the member or the group from the model's arguments in any tool, `get_profile` and `search_places` included. They come from the session.
- Never put the model key in browser code, or in a `NEXT_PUBLIC_` or `VITE_` variable, a log, a prompt or the repository.
- Never share a draft that carries a limit warning, and never share a schedule before the user's Save and the backend validation.
- Never report `toolCalls` or `seconds` in `plans.jsonl` that differ from the tool log or the wall time.
- Never put names or email addresses in a prompt or a run log. Use member labels, interests and places only.
- Never make a real model call in a unit or contract test.
- Never commit a real secret, and never move the `pa3` tag once it is pushed.
