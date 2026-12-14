# Thái handoff: analysis, sources, report skeleton

Updated 2026-12-14 after a self-review (see AI-LOG, Thái entries 7–9).

## What exists now

| Item | File | State |
|---|---|---|
| Contract draft (all sections; Thái owns §6–§7) | `CONTRACTS.md` | Waiting for the three approvals |
| Analysis script | `bench/analyze.py` | Works on synthetic logs; refuses logs that break CONTRACTS §7.1; 19 tests in `tests/test_analyze.py` |
| Synthetic log generator | `bench/fake_results.py` | Marks every event `synthetic: true`, writes `env.json` with commit `synthetic` |
| Verified sources | `docs/sources.md` | 29 facts (2026-12-11, re-checked 2026-12-14); H3' still open |
| REPORT skeleton (H8) | `REPORT.md` | §1 Question written; prediction waits for decisions 1 and 4; other sections have owners + word budgets |
| Slides, talk script, Facebook post (H8) | `docs/SLIDES_AND_TALK.md` | Waiting for the official numbers |
| Self-assessment table | `SELF_ASSESSMENT_REPORT.md` | Team table added; Thái's rows provisional, Vũ's and Linh's rows to fill |

Try it from `seminar/`:

```powershell
$env:PYTHONPATH='.'
python -m bench.fake_results build/fake-results --sensitivity
python -m bench.analyze --results build/fake-results
python -m unittest discover -s tests
```

`analyze.py` needs only the standard library for `summary.md` and
`analysis.json`. The PNG figures need `matplotlib`.

## For Linh (H5, before `freeze-v1`)

1. `pyproject.toml`: pin Python 3.12 or 3.13 (`crewai` refuses 3.14, sources.md F6)
   and add `matplotlib`. Optional: `uv run analyze` → `bench.analyze:main`.
2. `events.jsonl` with every field of CONTRACTS §5.1. `fault`,
   `orchestrator_verdict`, `window_ms` and `fault_rate` are now required;
   `routed_to` is needed for `payload_to_rogue`.
3. Count A2A calls under their v1.0 names (`SendMessage`,
   `SendStreamingMessage`) and log `final_a2a_state` as received on the wire
   (`TASK_STATE_COMPLETED` …). Record the negotiated wire version in `env.json`.
4. `env.json` per run (CONTRACTS §5.2), written from a clean commit.
   `analyze.py` refuses measured runs without it, from a dirty tree, or from
   two commits.
5. `classify.py` writes `classified.jsonl` (§6.1) with `fault`, `duplicate`
   and `db_orders`, and calls `bench.analyze.write_run_summary(run_dir)`.
6. Warm-up tasks stay in `events.jsonl` with `"warmup": true`; do not write a
   second `events.jsonl` anywhere under `results/`.
7. Sensitivity: one axis at a time, and do not re-run W 300 / rate 0.2 under
   `results/sensitivity/` (CONTRACTS §5).
8. Before freezing, run 20 tasks end-to-end and send the folder (H4).
   `analyze.py` will name any field or rule the logs break.

## For Vũ (H3, before `freeze-v1`)

1. **Seeded replica lag** (decision 3 below), with a test that shows the lag
   differs between tasks but is identical for the same seed under both policies.
2. **Agent Cards in the v1.0 shape**: `url` and `protocolVersion` inside
   `supportedInterfaces[]` with a `protocolBinding` (sources.md A11).
3. The fault mix (decision 4) and whether faults hit retries (decision 2).
4. H3: `uv.lock`, the A2A wire version the agents actually negotiate, the
   fault table with where each fault is injected in code, and the machine
   (CPU, RAM, OS).

## Open questions (team decision needed before `freeze-v1`)

1. **Is a duplicate also `silent_wrong`?** PLAN §1.4 defines `silent_wrong` to
   include "more than 1 order", so an `F1_written` task that `trust` re-sends
   is `silent_wrong` **and** `duplicate`. But PLAN §1.7 predicts
   `silent_wrong ≈ 12` (L1 + L2 + L3) **plus** `duplicate ≈ 2` as a separate count.
   Under §1.4 the prediction becomes ≈ 14 (12 + the 2 `F1_written` duplicates).
   Pick one rule, write it in CONTRACTS §6.1, and put the numbers back in REPORT §1.
2. **Do F1/F2 faults hit the retry too?** The schedule is keyed by `task_id`.
   If a retry reuses the `task_id`, F1/F2 repeat on every attempt and the task
   always ends as a reported failure. The synthetic generator assumes the fault
   hits the first attempt only.
3. **Replica lag is fixed (80 ms) in `infra/orders_db/app.py`.** PLAN §1.3 asks
   for a seeded distribution (median 80, p95 300). With a fixed lag the W sweep
   is a step function, and false alarms are either 0% or 100% of clean tasks.
   This is the part of the study that is really measured; fix it first.
4. **The fault mix differs from PLAN §1.3.** PLAN gives 4% to each of L1, L2,
   L3, F1, F2, with F1 split in half (2% written, 2% unwritten).
   `infra.faults.generate` deals the 20% round-robin over the **six** labels,
   so each gets ≈ 3.3%: L1 + L2 + L3 ≈ 10/100, not 12, and `F1_*` ≈ 6.7/100
   together. The synthetic run shows it: trust gives 14 silent wrong / 100 =
   10.5 (L1–L3) + 3.5 (`F1_written`). Either change the generator or change
   PLAN/REPORT.
5. **Python version.** `crewai` requires Python < 3.14 (sources.md F6); this
   machine's default is 3.14.
6. **Which repository do we hand in?** PLAN §2 plans a separate public repo;
   the work now lives in `AdvancedWeb/seminar` next to PA01–PA03, whose root
   README does not lead to the measure command. Proposal: split `seminar/`
   into its own public repo with `git subtree split --prefix seminar`, which
   keeps the history. Decide before README, REPORT line 1 and H10.
7. **The real deadline.** The brief's 2026-11-29 has passed and PLAN says it
   moved; fill the real dates into Ngày 1–12.

## H10 checklist (Thái, after freeze)

- A machine or user account that has never run the project; no cached
  `.venv`, no `uv` cache shortcuts beyond what README says.
- Follow README only, copy every command and its full output.
- Compare each number with REPORT: inside the reported min–max or not.
- Send the log to Linh; repeat until a clean run passes.

## Still blocked

- H3' (verified versions): needs `uv.lock` from Vũ/Linh.
- T5 (real numbers), Findings, Recommendation, slides, talk: need H6.
