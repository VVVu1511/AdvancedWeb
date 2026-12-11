# Thái handoff: analysis, sources, report skeleton

## What exists now

| Item | File | State |
|---|---|---|
| Contract draft (all sections; Thái owns §6–§7) | `CONTRACTS.md` | Waiting for the three approvals |
| Analysis script | `bench/analyze.py` | Works on synthetic logs; 10 tests in `tests/test_analyze.py` |
| Synthetic log generator | `bench/fake_results.py` | Marks every event `synthetic: true` |
| Verified sources | `docs/sources.md` | 26 facts checked on 2026-12-11; H3' still open |
| REPORT skeleton (H8) | `REPORT.md` | §1 Question written, other sections have owners + word budgets |
| Slides, talk script, Facebook post (H8) | `docs/SLIDES_AND_TALK.md` | Waiting for the official numbers |

Try it from `seminar/`:

```powershell
$env:PYTHONPATH='.'
python -m bench.fake_results build/fake-results --sensitivity
python -m bench.analyze --results build/fake-results
python -m unittest discover -s tests
```

`analyze.py` needs only the standard library for `summary.md` and
`analysis.json`. The PNG figures need `matplotlib`. **Linh:** please add it to
`pyproject.toml`, and add `uv run analyze` → `bench.analyze:main` if you like.

## H5: what Thái needs from `measure.py` / `classify.py` (Linh, before `freeze-v1`)

1. `events.jsonl`: the extra fields in CONTRACTS.md §5.1 (`routed_to`,
   `verify_wait_ms`, `retries`, `window_ms`, `fault_rate`) plus `warmup`.
   Without `routed_to`, `payload_to_rogue` cannot come from the log.
2. `classify.py` writes `classified.jsonl` (§6.1) and calls
   `bench.analyze.write_run_summary(run_dir)` for `summary.json`, so there is
   one implementation of every metric.
3. Sensitivity runs under `results/sensitivity/w<W>_f<rate>/<policy>/<seed>/`.
   Sweep one axis at a time: W ∈ {0, 100, 300, 1000} at rate 0.2, and
   rate ∈ {0, 0.1, 0.2, 0.3} at W = 300.

## Open questions found while building this (team decision needed)

1. **Is a duplicate also `silent_wrong`?** PLAN §1.4 defines `silent_wrong` to
   include "more than 1 order", so an `F1_written` task that `trust` re-sends
   is `silent_wrong` **and** `duplicate`. But PLAN §1.7 predicts
   `silent_wrong ≈ 12` (L1 + L2 + L3) **plus** `duplicate ≈ 2` as a separate count.
   Under §1.4 the prediction becomes ≈ 14 (12 + the 2 `F1_written` duplicates).
   Pick one rule, write it in CONTRACTS §6.1, and fix the prediction in REPORT §1
   **before** the runs.
2. **Do F1/F2 faults hit the retry too?** The schedule is keyed by `task_id`.
   If a retry reuses the `task_id`, F1/F2 repeat on every attempt and the task
   always ends as a reported failure. The synthetic generator assumes the fault
   hits the first attempt only. Vũ and Linh: decide and write it down.
3. **Replica lag is fixed (80 ms) in `infra/orders_db/app.py`.** PLAN §1.3 asks
   for a seeded distribution (median 80, p95 300). With a fixed lag the W sweep
   is a step function, and false alarms are either 0% or 100% of clean tasks.
4. **The fault mix differs from PLAN §1.3.** PLAN gives 4% to each of L1, L2,
   L3, F1, F2, with F1 split in half (2% written, 2% unwritten).
   `infra.faults.generate` deals the 20% round-robin over the **six** labels,
   so each gets ≈ 3.3%: L1 + L2 + L3 ≈ 10/100, not 12, and `F1_*` ≈ 6.7/100
   together. The synthetic run shows it: trust gives 14 silent wrong / 100 =
   10.5 (L1–L3) + 3.5 (`F1_written`). Either change the generator or change
   PLAN/REPORT, before the runs.
5. **Python version.** `crewai` requires Python < 3.14 (sources.md F6); this
   machine's default is 3.14. README and `pyproject.toml` must pin 3.12 or 3.13.

## Still blocked

- H3' (verified versions): needs `uv.lock` from Vũ/Linh.
- T5 (real numbers), Findings, Recommendation, slides, talk: need H6.
