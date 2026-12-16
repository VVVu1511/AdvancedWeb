# Thái handoff: analysis, sources, report skeleton

Updated 2026-12-16. `freeze-v1` (`c00b402`) is measured: 70 official runs in
`results/`. The sections "For Linh", "For Vũ" and "Open questions" below record
what was asked before the freeze; the status column of the table says how each
ended.

## What exists now

| Item | File | State |
|---|---|---|
| Contract | `CONTRACTS.md` | Approved for `freeze-v1` |
| Analysis script | `bench/analyze.py` | Accepted all 70 official runs; `results/summary.md` and `results/analysis.json` are its output |
| Verified sources | `docs/sources.md` | 29 facts (2026-12-11, re-checked 2026-12-14). Open: OWASP PDF wording (S2), not quoted anywhere |
| REPORT, Thái's sections | `REPORT.md` §1, §5–§8 | Filled with official numbers; §6 states the tail-latency cost of a longer W |
| Slides | `slides.pdf`, built by `scripts/build_slides.py` | 12 slides; Thái presents 1–3 and 10–12 |
| Talk | `TALK.md` | Team timing, required numbers, Thái's slide cues and a publishing checklist. Recording: **not done** |
| Self-assessment | `SELF_ASSESSMENT_REPORT.md` | 78/100 before the recording; criterion 4 needs the video and its times |

### How the open questions ended

| # | Question | Outcome |
|---|---|---|
| 1 | Duplicate also `silent_wrong`? | Yes when reported as success; prediction ≈ 14 committed in `4d7c1d6` before `freeze-v1` |
| 2 | Do faults hit retries? | No: a fault affects the first delivery only |
| 3 | Fixed 80 ms lag | Replaced by a seeded log-normal lag (median 80 ms, p95 300 ms) |
| 4 | Fault mix | PLAN §1.3 weights (4% L1, L2, L3, F2; 2% each F1) |
| 5 | Python version | 3.12–3.13 (`pyproject.toml`); frameworks not installed in replay mode |
| 6 | Which repository | `VVVu1511/AdvancedWeb`, folder `seminar/` (REPORT line 1) |
| 7 | Real deadline | **Still open:** confirm with the lecturer |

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

## H10: the measurement re-run from a fresh clone (Thái, 2026-12-16)

`docs/H10_FRESH_CLONE.md` re-ran the tests and `analyze`. This re-ran the
measurement itself, on Windows 11, from a new clone of `seminar` at `86298f0`:

```console
uv sync --locked --dev
uv run measure --runs 5 --tasks 200 --window 300 --fault-rate 0.2 --results build/h10
uv run analyze --results build/h10 --out build/h10 --no-figures
```

- `measure` took 52 s; every `env.json` records `dirty: false`.
- The headline table matches `results/summary.md` cell for cell.
- `classified.jsonl` is byte-identical to `results/<policy>/<seed>/` for all
  10 headline runs, so the labels do not depend on the machine or the commit
  after `freeze-v1`. The sensitivity runs were not repeated.

## Remaining for Thái

- Record slides 1–3 and 10–12 (cues in `TALK.md`), with Vũ and Linh in one video of at most 8:00.
- Put the link in `TALK.md`, the times in `SELF_ASSESSMENT_REPORT.md` criterion 4, recompute the total.
- Build the zip `<ID1>-<ID2>-<ID3>_<total>.zip` and check it holds every file the brief lists.
