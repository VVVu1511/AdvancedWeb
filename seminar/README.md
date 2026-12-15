# A2A trust-or-verify experiment

This study compares two policies after an order agent reports an outcome:

- `trust` accepts a completed task state.
- `verify` reads the primary system of record and compares the requested order
  before reporting success.

The default command uses deterministic replay-mode agent seams. It requires no
model key and records every task, fault, database dump and environment needed by
the analysis. It does **not** claim genuine A2A SDK interoperability; `--live`
remains disabled until the team supplies and tests that adapter.

## Requirements

- Python 3.12 or 3.13
- [uv](https://docs.astral.sh/uv/)
- Git, with a clean committed worktree for official measurements

## Install and test

Linux/macOS and PowerShell use the same commands:

```console
uv sync --dev
uv run python -m unittest discover -s tests
```

## Development dry run

This validates the full pipeline but marks every event `synthetic: true`.
Neither the report nor slides may quote its numbers.

```console
uv run measure --runs 1 --tasks 20 --warmup 10 --results build/dryrun --development
uv run analyze --results build/dryrun --out build/dryrun
```

## Official measurement

Commit all experiment code first. Then run from a clean checkout:

```console
uv run measure --runs 5 --tasks 200 --window 300 --fault-rate 0.2 --sensitivity
uv run analyze --results results --out results
```

The measurement refuses a dirty worktree. Each paired seed receives the same
fault schedule. Headline runs are written to `results/<policy>/<seed>/`;
sensitivity runs are under `results/sensitivity/`. Every run contains:

- `events.jsonl`
- `fault_schedule.json`
- `db_dump.json`
- `classified.jsonl`
- `summary.json`
- `env.json`

`analyze` validates pairing, routing, policy isolation, database labels and code
version before writing `summary.md`, `analysis.json`, and figures.

## Experimental decisions awaiting team approval

- Fault weights follow PLAN §1.3: 4% each for L1, L2, L3 and F2; 2% each for
  `F1_written` and `F1_unwritten`.
- A scheduled fault affects the first delivery attempt. Retries are clean.
- A duplicate is also `silent_wrong` when the orchestrator reports success;
  `duplicate` is additionally counted as an overlapping secondary metric.
- Replica lag is a deterministic per-task log-normal simulation with median
  80 ms and p95 300 ms.

These choices must be approved in `CONTRACTS.md` before `freeze-v1`.
