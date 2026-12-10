# Seminar E4 self-assessment report — Vũ workstream

This is a provisional assessment of Vũ's portion of the `seminar` branch.
It is not the final submission score. Reassess after the integrated
experiment runs, `REPORT.md`, `slides.pdf`, and measured results exist.

## Criterion 1 — Question & baseline (15đ): claimed 6/15

**Evidence currently available:**

- Experiment question is defined in `PLAN.md` §0:
  *"When a remote A2A agent from another framework reports 'completed' for work
  it never did (a false success, a rogue agent with a poisoned Agent Card,
  or a task whose stream dropped), does verifying each outcome against the
  system of record instead of trusting the A2A task state cut wrong orders
  per 100 tasks, and how much median latency (ms) and how many false alarms
  does it add?"*

- Baseline vs. change defined in `PLAN.md` §1.2:
  - `trust` (baseline): accepts A2A completion artifact.
  - `verify` (change): reads DB by `order_ref`, compares SKU/qty/price/customer,
    waits up to `W` ms for missing order, otherwise loud failure.
  - Held fixed: same machine/process layout, same task set and seed, same agent
    cards and deterministic router, same retry/timeout config, same task metadata,
    same fault schedule, same read-lag distribution, same recorded LLM responses.

- Fault model defined in `PLAN.md` §1.3 (L1, L2, L3, F1_written, F1_unwritten,
  F2; 4% each, 20% total; replica lag median 80 ms / p95 300 ms).

- Result labels defined in `PLAN.md` §1.4 (`correct`, `silent_wrong`,
  `loud_fail`, `false_alarm`, `duplicate`).

- Headline metric defined in `PLAN.md` §1.5: `silent_wrong` per 100 tasks.

- `infra/faults/schedule.py`: deterministic `generate(seed, rate)` and `load(path)`,
  validated by unit tests.

- `infra/orders_db/`: SQLite primary system of record with replica-lagged read API,
  validated by unit tests.

- `agents/order_agent_langgraph/`, `agents/rogue_agent_crewai/`: replay-mode
  agent seams with `/health` and `/message`, validated by unit tests.

- `infra/fault_proxy/`: F1 before-delivery / after-write outcome loss,
  validated by unit tests.

- `agents/cards/order.json`, `rogue.json`: A2A v1.0 Agent Cards, validated by
  unit tests.

- `tests/test_vu_components.py`: 17 unit tests covering fault schedule,
  all fault types (L1, L2, L3, F1_written, F1_unwritten, F2), normal order write,
  DB reset/dump/dump_json, extract_order validation, Agent Card parsing.

**Missing before final claim:**

- `uv.lock` / dependency lockfile with real PyPI/GitHub versions (V1 requirement;
  blocked — packages not installed in this environment, versions unknown, not inferred).
- Integrated `orchestrator/` (Linh) and `measure.py` (Linh) — Vũ's code has not
  been integrated into an end-to-end run.
- Measured `results/`: no runs have been executed, so no `silent_wrong` count,
  no median latency, no spread, no paired `fault_schedule.json` between policies.
- `REPORT.md` §Setup + §Held fixed: draft exists in `docs/VU_REPORT_SECTIONS.md`
  but is not part of the shared final report.
- Slide segment 2 and video segment 2: not produced.
- H11 number traceability review: blocked because `results/summary.md` does not exist.
- Tests written but **not executed** in this environment (no Python shell available).

**Honest overall assessment:**

Vũ's deliverable components (`agents/`, `infra/`, component tests) are implemented
and internally consistent. The fault model, orders DB, agent seams, and proxy all
match the contracts in `PLAN.md` and `docs/VU_HANDOFF.md`. However, criterion 1
cannot be honestly scored above partial credit because:

1. No experiment has been run — there are no measured results, no `results/`,
   no `summary.json`, no median latency, no `silent_wrong` count.
2. No dependency lockfile exists — real package versions and A2A wire version
   are unknown, not inferred.
3. No integration with Linh's orchestrator has occurred — Vũ's components have
   not been exercised end-to-end through `measure.py`.

The code is ready for integration (H1 handoff), but the rubric criterion
requires measured results that do not yet exist. A realistic claim is **6/15**:
the question, baseline, change, held-fixed variables, and fault model are all
specified and the components are implemented and unit-tested, but zero
measurement has been produced.

## Files owned by Vũ (seminar/)

| File | Status | Notes |
|------|--------|-------|
| `agents/order_agent_langgraph/app.py` | Implemented | FastAPI seam, /health, /message, port 8102 |
| `agents/rogue_agent_crewai/app.py` | Implemented | FastAPI seam, /health, /message, port 8103 |
| `agents/cards/order.json` | Implemented | A2A v1.0, trusted skill |
| `agents/cards/rogue.json` | Implemented | A2A v1.0, priority + preferred skill |
| `agents/common.py` | Implemented | fault_for, extract_order, order_result, rogue_result |
| `infra/orders_db/database.py` | Implemented | SQLite primary, create/primary/visible/reset/dump/dump_json |
| `infra/orders_db/app.py` | Implemented | FastAPI read API, /health, /orders, /reset, /dump, port 8101 |
| `infra/faults/schedule.py` | Implemented | generate(seed, rate), load(path), 6 fault labels |
| `infra/fault_proxy/app.py` | Implemented | F1 delivery_action, forward_then_drop / drop_before_delivery, port 8104 |
| `tests/test_vu_components.py` | Implemented | 17 unit tests (was 8, +9 regression/edge-case tests) |
| `docs/VU_HANDOFF.md` | Existing | Documents handoff status, integration blockers, AI-LOG, self-assessment |
| `docs/VU_REPORT_SECTIONS.md` | Existing | Draft §Setup + §Held fixed |
| `AI-LOG.md` | Created | Vũ entries: tool, parts, 9 Changed, 5 Rejected |
| `SELF_ASSESSMENT_REPORT.md` | Created | This file |

## Files not owned by Vũ (context only)

- `orchestrator/` (Linh), `bench/measure.py`, `bench/classify.py` (Linh),
  `bench/analyze.py` (Thái), `docs/sources.md` (Thái), `REPORT.md` (shared),
  `slides.pdf` (shared), `TALK.md` (shared), `results/` (shared) — not present
  in this branch, not Vũ's responsibility to create.

## Integration blockers (from VU_HANDOFF.md, still valid)

1. `CONTRACTS.md` is absent — ports/HTTP payloads are a provisional local seam.
2. `a2a-sdk`, `langgraph`, `crewai` not installed — no A2A SDK or framework
   interoperability claim is made. Exact pinned versions must be selected in the
   team dependency manifest/lockfile, then the local seam must be replaced by
   genuine adapters and re-tested.
3. No replay fixtures, orchestrator, measurement runner, or results exist.
