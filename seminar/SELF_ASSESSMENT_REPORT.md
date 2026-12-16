# SELF_ASSESSMENT_REPORT — Seminar E4

> Final evidence review, 2026-12-15. The current score excludes the human talk,
> which has not yet been recorded or published.

| # | Criterion | Owner | Claimed | Evidence |
|---|---|---|---:|---|
| 1 | Question and baseline | Vũ | 14 / 15 | REPORT §1–§3; approved fault model; paired controls; analyzer-validated official runs. Replay seams limit the cross-framework claim |
| 2 | Measurement reruns | Linh | 28 / 30 | `freeze-v1`; README; `uv run measure`; 5 seeds × 2 policies plus sensitivity; complete `results/`; 61 tests and CI |
| 3 | Findings and recommendation | Thái | 18 / 20 | REPORT §5–§7; paired median, min–max and IQR in `results/summary.md`; four generated figures; recommendation and exclusions |
| 4 | Talk | Thái | 0 / 15 | `slides.pdf` and a 7:30 timed script exist, but a human recording and public link are still required |
| 5 | Sources and facts | Thái | 8 / 10 | `docs/sources.md` contains 29 checked facts with URL, date and excerpt; REPORT distinguishes researched framework releases from installed dependencies |
| 6 | AI log | Team | 10 / 10 | Vũ, Thái and Linh each record applied changes and rejected or corrected assistant output in `AI-LOG.md` |
| | **Total before recording** | | **78 / 100** | Recompute criterion 4 only after verifying the recording and timestamps |

## Criterion 1 evidence

- REPORT §1 states the measurable question and preregistered prediction.
- REPORT §3 defines the single policy change and held-fixed variables.
- `infra/faults/schedule.py` generates deterministic, paired faults.
- `bench/analyze.py` rejects unpaired schedules, routing changes, inconsistent
  labels, dirty runs and mixed commits.

## Criterion 2 evidence

- `uv run measure --runs 5 --tasks 200 --window 300 --fault-rate 0.2
  --sensitivity` produced 70 official runs from tagged commit `c00b402`.
- Every run contains events, schedule, DB dump, labels, summary and environment.
- All 70 `env.json` files record `freeze-v1` and `dirty: false`.
- `results/summary.md` contains no synthetic-data banner.
- CI installs from `uv.lock`, runs 61 tests and exercises the paired pipeline.

## Criterion 3 evidence

- REPORT §5 quotes only generated headline and sensitivity numbers.
- `results/analysis.json` preserves per-seed values and paired differences.
- `results/figures/` contains headline, latency and two sensitivity figures.
- REPORT §6 names conditions where verification should not be used.
- REPORT §6 states the cost of a longer W: p95 310 ms → 1010 ms at W = 1000
  (`results/analysis.json`), also on slide 10.
- REPORT §7 says what would change the result: clustered faults, a longer lag
  tail, network latency and an LLM router.

## Criterion 4 evidence still required

After recording, replace the pending link in `TALK.md`, verify it while signed
out, and record the actual timestamps for: the question, run log, headline and
spread, recommendation, and each member's speaking segment. The video must not
exceed eight minutes.
Thái's slide cues and the publishing checklist are in `TALK.md`.

## Criterion 5 evidence

`docs/sources.md` records official A2A releases/specification, PyPI releases,
OWASP guidance, papers and issue status. REPORT §2 and §7 state that replay mode
does not install or negotiate the researched agent frameworks.

## Criterion 6 evidence

`AI-LOG.md` records concrete applied changes and rejected output for all three
workstreams. Examples include rejecting synthetic findings, incorrect A2A dates,
misstated deployment counts and an invalid official run from a dirty tree.

## Work not completed

- Genuine `a2a-sdk`, Google ADK, LangGraph and CrewAI interoperability.
- A real database replica, WAN deployment or live LLM extraction.
- Human-recorded talk, public video link, class submission and Facebook posting.
