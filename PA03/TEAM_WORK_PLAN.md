# PA#3 — AI Travel Planner: Team Work Plan

**Course:** CSC13114 — Advanced Web Application Development  
**Milestone:** PA#3 — Prototype with the LLM feature running  
**Team:** Phạm Ngọc Thái (23127472), Vũ Văn Vũ (23127543), Nguyễn Phan Hùng Linh (23127081)  
**Build window:** Monday 07/12/2026 to Saturday 12/12/2026  
**Internal feature-complete deadline:** Saturday 12/12/2026, 18:00  
**Official submission deadline:** Tuesday 15/12/2026, 22:00

This plan follows the PA#3 rubric and *AI Travel Planner — the class project*, sections 3–7. The team completes and verifies all code and evidence by 12/12; 13–15/12 are reserved for packaging, final deployment verification, tagging, and submission, not new feature work.

## Non-negotiable PA#3 rules

- Use the published checked place dataset and name its `dataset.json` version in `PA3.md`. If it is unavailable, use compatible team data and say so in `PA3.md`.
- The backend calls a real model. The model accesses data only through these seven JSON tools: `get_profile`, `search_places`, `get_menu`, `get_travel_time`, `get_weather`, `compute_cost`, and `validate_plan`.
- Tool arguments are validated. User and group identity always come from the session, never model arguments. Only places and interests—not names or email addresses—may enter prompts or run logs.
- Money is calculated only by `compute_cost`; model output is schema-validated before backend validation.
- Enforce and test: at most 2 repair rounds, 12 tool calls, and 90 seconds. On a limit, return the best draft with a visible red warning; do not share it.
- The user confirms candidate places (remove/pin) before scheduling, then reviews/edits the schedule and per-person spending before pressing **Save**. Nothing is visible to other group members before Save; repeated Save shares one schedule.
- On every Save—including a user-edited schedule—the backend validates: existing places/items, opening hours, travel gaps, individual/lowest-group-cap and group-total spending, and outdoor stops when rain probability exceeds 60%.

## Ownership and work breakdown

Each member owns one vertical area, its tests, and its documentation/evidence. A task is complete only when its tests pass and its owner has handed it to the stated dependent owner.

### Vũ — checked data, search/groups, and backend validator

| ID | Deliverable and definition of done | Depends on | Deadline |
|---|---|---|---|
| V1 | Load/version the checked dataset; implement search by type, district, weekday/time (including every opening period), and price level; exclude places lacking hours, ticket price, or menu from agent candidates. Provide place detail/menu data and product credits for OpenStreetMap, Wikimedia, and Open-Meteo. | Published data (or documented fallback data) | 08/12 18:00 |
| V2 | Implement group invite/link flow, group total, and a personal cap per member. API refuses attempts to change another member’s cap using the status defined by the contract. Add tests. | Existing authentication/session | 09/12 12:00 |
| V3 | Implement server-side `validate_plan` and final Save validation: five named rules (existence, hours, travel gap, individual/lowest cap + group total, rain). Return a rule-specific error. Use fixed weather data in tests. | V1, V2; travel-time/weather interfaces from T1 | 10/12 12:00 |
| V4 | Add direct-request tests for a closed place, over-lowest-cap member, short travel gap, invented place/item, and rainy outdoor stop. Ensure tests land before or with validator code; document test commands. | V3 | 11/12 12:00 |

### Thái — agent tools, model loop, limits, and CLI evaluation

| ID | Deliverable and definition of done | Depends on | Deadline |
|---|---|---|---|
| T1 | Define and implement the seven JSON-tool interfaces with argument validation. Tools derive user/group from session; `compute_cost` is plain code; prompts/logs contain only permitted place and interest data. | V1, V2 | 09/12 18:00 |
| T2 | Implement the server-side real-model agent: schema-validate model output; collect and score candidates; propose 8–12 places/day frame; build schedule; call `compute_cost` and `validate_plan`; permit at most two repair rounds. Keep the model key server-only. | T1, V3 | 10/12 18:00 |
| T3 | Enforce 12 tool calls and 90 seconds in code; return best draft plus red warning when any limit is hit. Add fake-model, no-network tests for each of the three limits (repair rounds, tool calls, time). | T2 | 11/12 12:00 |
| T4 | Provide the documented CLI command taking a data folder and requests file and writing `plans.jsonl` and `tool-log.jsonl`. Run it on the published dev set, or at least five team requests covering differing group caps, a closed weekday, and an outdoor place; preserve `eval.mjs` and published data byte-for-byte; commit the run and report. | T1–T3, V1–V3 | 12/12 12:00 |

### Hùng Linh — confirmation UX, sharing/save gate, deployment, and submission evidence

| ID | Deliverable and definition of done | Depends on | Deadline |
|---|---|---|---|
| L1 | Build the first confirmation: display the agent’s 8–12 candidates with score/reasoning; users can remove or pin before confirming. A pinned place is retained and a removed one omitted from the schedule. Add interaction tests. | T2 | 11/12 12:00 |
| L2 | Build the second confirmation: show schedule and per-person spending; allow manual edits; Save invokes backend validation. Drafts are private; after Save, group members can view one shared schedule; duplicate Save remains one schedule. Test with a second member/direct request. | L1, V3, T2 | 11/12 18:00 |
| L3 | Deploy the application publicly and verify search, group caps, both confirmations, private draft, and Save with the four PA3 test accounts. Record a ≤5-minute request-to-Save walkthrough. | V1–V4, T2–T3, L1–L2 | 12/12 15:00 |
| L4 | Prepare evidence files: `PA3.md` (URL, four group accounts, dataset version, agent command, committed-run/eval location, recording link), `AI-LOG.md` (tool/part and specific Changed/Rejected entries), and `SELF_ASSESSMENT_REPORT.md` (all seven criteria, claimed marks, evidence, unmet work). | T4, L3; evidence from all owners | 12/12 18:00 |

## Dependency and hand-off map

```text
V1 checked data/search ─┬─> T1 seven tools ─> T2 agent loop ─> L1 candidate confirmation
V2 groups/caps ─────────┘                  ├─> T3 limits/tests
                                           └─> L2 schedule confirmation/Save
V1 + V2 + T1 ─> V3 backend validator ──────┬─> T2 agent repair
                                            ├─> V4 direct-request validator tests
                                            └─> L2 final Save gate
V3 + T3 ─> T4 CLI run/eval ─> L4 submission evidence
V4 + L2 + T4 ─> L3 deployment verification ─> L4 final documents
```

Owners must agree the tool/request schemas at the 07/12 kickoff. Vũ supplies stable search, group, validator, weather, and travel-time contracts; Thái supplies the agent/draft contract; Hùng Linh supplies the confirmation and Save integration contract. Any contract change requires notifying the dependent owner and updating its tests the same day.

## Day-by-day execution plan

| Date | Team outcome and accountable work |
|---|---|
| **Mon 07/12** | Kickoff: inspect published data/dev-set format, agree schemas and test commands, create one-part-per-commit work streams. Vũ starts dataset/search and group contracts; Thái starts tool contracts; Hùng Linh establishes confirmation/save UI shell and deployment path. |
| **Tue 08/12** | V1 complete. Team reviews search (including midday breaks), candidate eligibility, place detail/menu, and data version. Thái connects data-backed tool stubs. |
| **Wed 09/12** | V2 and T1 complete. Demonstrate group invite/caps and all seven validated tool interfaces. Freeze tool/session identity contract. |
| **Thu 10/12** | V3 and T2 complete. Demonstrate real-model tool calls, 8–12 candidates, code-only costing, schema validation, repair loop, and backend validator. |
| **Fri 11/12** | V4, T3, L1, and L2 complete. Run malicious/direct-request validator tests; demonstrate both confirmations, pin/remove behavior, draft privacy, one shared schedule, and three agent-limit tests. Fix integration defects by 18:00. |
| **Sat 12/12** | T4 complete by noon; L3 deployment and recording by 15:00; L4 evidence/docs and full regression by 18:00. Each member reviews another area. Stop feature work after 18:00; only release blockers may be fixed. |
| **Sun 13/12 to Tue 15/12** | Submission-only buffer: recheck public deployment and documents, tag the exact commit `pa3`, push the tag, create the required zip (including `.git`) with ascending student IDs and self-assessed total, and submit by Tuesday **15/12 at 22:00**. |

## Workload balance and acceptance checklist

| Member | Primary rubric coverage | Completion evidence |
|---|---|---|
| Thái | Seven-tool agent (2), CLI/eval (5), limits/tests (6) | Tool logs, fake-model limit tests, committed `plans.jsonl`/`tool-log.jsonl` and eval report |
| Vũ | Search/groups (1), backend validator (4), test-first commits (6) | Search/group demo, five-rule validator, direct-request tests, focused commits |
| Hùng Linh | Two confirmations (3), deployment and hand-in evidence (7) | Two-account privacy/Save demo, public URL/recording, complete `PA3.md`, `AI-LOG.md`, self-assessment |

Before the 12/12 internal deadline, the whole team must confirm:

- the deployment has working search, group caps, agent, both confirmations, and final backend Save validation;
- all unit tests run without network access and no browser asset contains a model key;
- each validator rule and each agent limit has a committed test, with focused commits rather than a rewritten history;
- the committed CLI run, tool log, data, and `eval.mjs` are reproducible; and
- the three required English Markdown files contain specific evidence that matches the repository and deployment.
