"""Run the paired trust/verify experiment and write contract-compliant logs."""

from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
from pathlib import Path
from typing import Any

from bench.classify import classify_run
from infra.faults import generate
from infra.orders_db import OrdersDatabase
from orchestrator import Orchestrator, Router, RunConfig


PLAN_MIX = {"L1": 4, "L2": 4, "L3": 4, "F1_written": 2, "F1_unwritten": 2, "F2": 4}
ROOT = Path(__file__).parents[1]
CARDS = (ROOT / "agents/cards/order.json", ROOT / "agents/cards/rogue.json")


def _git(*args: str) -> str:
    result = subprocess.run(["git", *args], cwd=ROOT, text=True, capture_output=True, check=True)
    return result.stdout.strip()


def code_state() -> tuple[str, bool]:
    # This project lives in a monorepo. Untracked coursework outside seminar/
    # must not invalidate the experiment, while any change inside this subtree
    # still makes an official run fail closed.
    return _git("rev-parse", "HEAD"), bool(_git("status", "--porcelain", "--", "."))


def _environment(
    *, commit: str, dirty: bool, command: str, seed: int, policy: str,
    tasks: int, warmup: int, window_ms: int, fault_rate: float,
) -> dict[str, Any]:
    return {
        "commit": commit,
        "dirty": dirty,
        "tag": _git("describe", "--tags", "--exact-match") if _has_exact_tag() else None,
        "command": command,
        "python": platform.python_version(),
        "packages": {"fastapi": "0.127.1", "httpx": "0.28.1", "uvicorn": "0.40.0"},
        "a2a_wire_version": "replay-seam (Agent Cards declare 1.0)",
        "machine": {
            "cpu": platform.processor() or platform.machine(),
            "ram_gb": None,
            "os": platform.platform(),
            "on_power": None,
        },
        "seed": seed,
        "policy": policy,
        "tasks": tasks,
        "warmup": warmup,
        "window_ms": window_ms,
        "fault_rate": fault_rate,
        "replica_lag": {"distribution": "lognormal", "median_ms": 80, "p95_ms": 300},
        "timeout_ms": 1_000,
        "max_retries": 2,
        "mode": "replay",
    }


def _has_exact_tag() -> bool:
    return subprocess.run(
        ["git", "describe", "--tags", "--exact-match"], cwd=ROOT,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    ).returncode == 0


def _order(index: int) -> dict[str, Any]:
    return {
        "sku": f"SKU-{index % 17:02d}",
        "qty": index % 5 + 1,
        "price": float(10 + index % 23),
        "customer": f"customer-{index % 11:02d}",
    }


def run_one(
    run_dir: Path, *, policy: str, seed: int, tasks: int, warmup: int,
    window_ms: int, fault_rate: float, commit: str, dirty: bool,
    command: str, development: bool,
) -> dict[str, Any]:
    run_dir.mkdir(parents=True, exist_ok=True)
    counted_ids = [f"t-{index:04d}" for index in range(1, tasks + 1)]
    warmup_ids = [f"warmup-{index:03d}" for index in range(1, warmup + 1)]
    schedule = {task_id: "none" for task_id in warmup_ids}
    schedule.update(generate(counted_ids, seed, fault_rate, mix=PLAN_MIX))
    (run_dir / "fault_schedule.json").write_text(json.dumps(schedule, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    db_path = run_dir / "orders.sqlite"
    if db_path.exists():
        db_path.unlink()
    database = OrdersDatabase(db_path)
    router = Router(CARDS)
    orchestrator = Orchestrator(router, database, RunConfig(policy, seed, window_ms))
    events = []
    logical_time = 1_700_000_000.0 + seed * 10_000
    for index, task_id in enumerate((*warmup_ids, *counted_ids), 1):
        order = _order(index)
        result = orchestrator.execute(task_id, order, schedule[task_id])
        started = logical_time
        ended = started + result.latency_ms / 1000
        logical_time = ended + 0.001
        events.append({
            "run": f"{policy}-s{seed}",
            "seed": seed,
            "policy": policy,
            "task_id": task_id,
            "order_ref": orchestrator.order_ref(seed, task_id),
            "requested_order": order,
            "fault": schedule[task_id],
            "warmup": task_id.startswith("warmup-"),
            "ts_start": started,
            "ts_end": ended,
            "latency_ms": result.latency_ms,
            "a2a_calls": result.a2a_calls,
            "db_reads": result.db_reads,
            "final_a2a_state": (
                "TASK_STATE_COMPLETED" if result.final_state == "completed" else result.final_state
            ),
            "orchestrator_verdict": result.verdict,
            "window_ms": window_ms,
            "fault_rate": fault_rate,
            "routed_to": result.routed_to,
            "verify_wait_ms": result.verify_wait_ms,
            "retries": result.retries,
            "synthetic": development,
        })
    (run_dir / "events.jsonl").write_text(
        "".join(json.dumps(event, sort_keys=True) + "\n" for event in events), encoding="utf-8"
    )
    (run_dir / "db_dump.json").write_text(database.dump_json() + "\n", encoding="utf-8")
    env = _environment(
        commit=commit, dirty=dirty, command=command, seed=seed, policy=policy,
        tasks=tasks, warmup=warmup, window_ms=window_ms, fault_rate=fault_rate,
    )
    (run_dir / "env.json").write_text(json.dumps(env, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    classify_run(run_dir)
    return json.loads((run_dir / "summary.json").read_text(encoding="utf-8"))


def _run_path(root: Path, policy: str, seed: int, window: int, rate: float, headline: tuple[int, float]) -> Path:
    if (window, rate) == headline:
        return root / policy / str(seed)
    return root / "sensitivity" / f"w{window}_f{rate:g}" / policy / str(seed)


def run_experiment(args: argparse.Namespace, command: str) -> list[dict[str, Any]]:
    commit, dirty = code_state()
    if dirty and not args.development:
        raise RuntimeError("official measurement requires a clean commit; commit changes or use --development")
    conditions = [(args.window, args.fault_rate)]
    if args.sensitivity:
        conditions += [(window, args.fault_rate) for window in (0, 100, 1_000) if window != args.window]
        conditions += [(args.window, rate) for rate in (0.0, 0.1, 0.3) if rate != args.fault_rate]
    summaries = []
    for window, rate in conditions:
        for seed in range(1, args.runs + 1):
            for policy in ("trust", "verify"):
                summaries.append(run_one(
                    _run_path(args.results, policy, seed, window, rate, (args.window, args.fault_rate)),
                    policy=policy, seed=seed, tasks=args.tasks, warmup=args.warmup,
                    window_ms=window, fault_rate=rate, commit=commit,
                    dirty=dirty, command=command, development=args.development,
                ))
    return summaries


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--tasks", type=int, default=200)
    parser.add_argument("--warmup", type=int, default=10)
    parser.add_argument("--window", type=int, default=300)
    parser.add_argument("--fault-rate", type=float, default=0.2)
    parser.add_argument("--results", type=Path, default=Path("results"))
    parser.add_argument("--sensitivity", action="store_true")
    parser.add_argument("--development", action="store_true", help="mark generated logs synthetic and allow a dirty tree")
    parser.add_argument("--live", action="store_true", help="reserved for the genuine A2A adapter")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.live:
        print("--live is unavailable until the team supplies a genuine A2A SDK adapter and model fixtures", file=sys.stderr)
        return 2
    if args.runs < 1 or args.tasks < 1 or args.warmup < 0 or args.window < 0 or not 0 <= args.fault_rate <= 1:
        print("invalid run/task/warmup/window/fault-rate value", file=sys.stderr)
        return 2
    command = "uv run measure " + " ".join(argv if argv is not None else sys.argv[1:])
    try:
        summaries = run_experiment(args, command)
    except (RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print("policy seed silent_wrong/100 false_alarm/100 latency_p50 db_reads")
    for summary in summaries:
        print(
            f"{summary['policy']:6} {summary['seed']:4} "
            f"{summary['per_100']['silent_wrong']:16g} {summary['per_100']['false_alarm']:15g} "
            f"{summary['latency_p50']:11g} {summary['db_reads_mean']:8g}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
