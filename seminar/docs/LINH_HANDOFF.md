# Linh handoff: orchestrator and reproducible measurement

## Implemented

- Deterministic Agent Card router in `orchestrator/router.py`.
- Shared orchestrator with one contained trust/verify policy branch in
  `orchestrator/core.py`.
- `uv run measure` with paired schedules, fresh databases, warm-ups, five-seed
  runs, sensitivity conditions, environment capture and synthetic development
  protection.
- `bench/classify.py`, which assigns labels from `events.jsonl` and the primary
  `db_dump.json`, then invokes Thái's shared summarizer.
- Fresh-clone instructions in `README.md` and 6 Linh-specific tests. The full
  suite currently contains 61 passing tests.

## H4/H2 development validation

The full official-shaped matrix was exercised without claiming a measurement:

```console
uv run measure --runs 5 --tasks 200 --warmup 10 --window 300 \
  --fault-rate 0.2 --sensitivity --results build/linh-validation --development
uv run analyze --results build/linh-validation --out build/linh-validation
```

The analyzer accepted all 70 paired runs (5 seeds × 2 policies × 7
conditions), generated `summary.md`, `analysis.json`, and four PNG figures, and
displayed the mandatory synthetic-data banner. The run covered `none`, L1, L2,
L3, F1_written, F1_unwritten and F2. No development number has been copied into
REPORT.md or slides.

Expected-versus-observed behavior was consistent for every injected fault:

| Fault | trust | verify |
|---|---|---|
| L1/L2/L3 | accepts the false completion (`silent_wrong`) | rejects it (`loud_fail`) |
| F1_written | retries and creates a duplicate | finds the persisted order; no retry |
| F1_unwritten | retries cleanly and succeeds | reports failure after the verification window |
| F2 | retries cleanly and succeeds | reports failure after the verification window |
| none with lag > W | succeeds | `false_alarm` |

## Decisions needing team approval before `freeze-v1`

1. PLAN-weighted fault mix: 4 each for L1/L2/L3/F2 and 2 each for the two F1 variants.
2. A scheduled fault affects the first attempt; retries are clean.
3. A successful duplicate is both `silent_wrong` and `duplicate`.
4. Replay seams are sufficient for the measured study, or Vũ must replace them
   with genuine `a2a-sdk`/framework adapters before the official run.

## Remaining external handoffs

- Vũ: review the retry semantics, replace/approve the replay seam, and approve
  CONTRACTS §1–§4.
- Thái: approve CONTRACTS §6–§7 and run H10 from a fresh clone.
- Team: approve the decisions above, merge, tag `freeze-v1`, then execute the
  official non-development command from one clean commit.
