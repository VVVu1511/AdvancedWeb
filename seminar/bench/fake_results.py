"""Write SYNTHETIC run logs in the CONTRACTS.md format, to build analyze.py early.

Nothing here is a measurement. Every event carries ``"synthetic": true`` and
analyze.py stamps a warning on every output made from it. The simulation only
follows the rules in PLAN.md §1.2–§1.4 so that the tables and figures have a
realistic shape before Linh's measure command exists.

    python -m bench.fake_results build/fake-results
    python -m bench.analyze --results build/fake-results
"""

from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path
from typing import Any

from infra.faults import generate

POLL_MS = 50
READ_MS = 3.0
TIMEOUT_MS = 2000.0
MAX_RETRIES = 2


def _rng(*parts: Any) -> random.Random:
    # str seeds are hashed with SHA-512, so this is stable across processes.
    return random.Random("-".join(map(str, parts)))


def _lag_ms(rng: random.Random) -> float:
    # Log-normal replica lag: median 80 ms, p95 about 300 ms (PLAN.md §1.3).
    return rng.lognormvariate(math.log(80), math.log(300 / 80) / 1.645)


def _wait_for_order(lag: float | None, window: int) -> tuple[bool, float, int]:
    """Poll the read API every POLL_MS until the order shows or W runs out."""
    if lag is not None and lag <= window:
        polls = math.ceil(lag / POLL_MS)
        return True, float(polls * POLL_MS), 1 + polls
    polls = window // POLL_MS
    return False, float(window), 1 + polls


def simulate_task(policy: str, fault: str, window: int, seed: int, task_id: str) -> dict[str, Any]:
    """One task under one policy. Same seed + task_id => same lag and agent time."""
    rng = _rng(seed, task_id)
    agent_ms = max(15.0, rng.gauss(45, 8))
    lag = _lag_ms(rng)
    calls, reads, wait, latency, retries = 1, 0, 0.0, agent_ms, 0
    orders: list[dict[str, Any]] = []  # primary rows written for this order_ref
    routed_to = "rogue" if fault == "L3" else "order"

    def write(correct: bool = True) -> None:
        orders.append({"correct": correct})

    def verify_completed() -> bool:
        nonlocal reads, wait, latency
        visible_lag = lag if orders else None
        found, waited, polls = _wait_for_order(visible_lag, window)
        reads += polls
        wait += waited
        latency += waited + polls * READ_MS
        return found and any(order["correct"] for order in orders)

    def resend() -> str:
        nonlocal calls, retries, latency
        calls += 1
        retries += 1
        latency += agent_ms
        write()  # F1/F2 are transient: the retry reaches the honest agent and succeeds
        return "completed"

    # First attempt.
    if fault in ("none", "F1_written"):
        write()
    elif fault == "L2":
        write(correct=False)
    state = {"F1_written": "stream_lost", "F1_unwritten": "stream_lost", "F2": "timeout"}.get(fault, "completed")
    if fault in ("F1_written", "F1_unwritten"):
        latency = agent_ms * 0.6
    elif fault == "F2":
        latency = TIMEOUT_MS

    if state == "completed":
        verdict = "success" if policy == "trust" or verify_completed() else "failure"
    elif policy == "trust":
        state = resend()
        verdict = "success"
    else:
        # verify: look in the system of record before re-sending.
        if verify_completed():
            verdict = "success"
        else:
            state = resend()
            verdict = "success" if verify_completed() else "failure"

    correct_orders = sum(order["correct"] for order in orders)
    if verdict == "success":
        label = "correct" if len(orders) == 1 and correct_orders == 1 else "silent_wrong"
    else:
        label = "false_alarm" if len(orders) == 1 and correct_orders == 1 else "loud_fail"
    return {
        "event": {
            "latency_ms": round(latency, 3),
            "a2a_calls": calls,
            "db_reads": reads,
            "final_a2a_state": state,
            "orchestrator_verdict": verdict,
            "routed_to": routed_to,
            "verify_wait_ms": round(wait, 3) if policy == "verify" else None,
            "retries": retries,
        },
        "label": label,
        "duplicate": len(orders) > 1,
        "db_orders": len(orders),
    }


def write_run(run_dir: Path, policy: str, seed: int, tasks: int, warmup: int, window: int, rate: float) -> None:
    run_dir.mkdir(parents=True, exist_ok=True)
    counted_ids = [f"t-{index:04d}" for index in range(tasks)]
    schedule = generate(counted_ids, seed, rate)
    (run_dir / "fault_schedule.json").write_text(json.dumps(schedule, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    run = f"{policy}-s{seed}"
    clock = 1_780_000_000.0 + seed * 10_000
    events, classified, dump = [], [], []
    for task_id in [f"w-{index:03d}" for index in range(warmup)] + counted_ids:
        fault = schedule.get(task_id, "none")
        outcome = simulate_task(policy, fault, window, seed, task_id)
        latency = outcome["event"]["latency_ms"]
        events.append({
            "run": run, "seed": seed, "policy": policy, "task_id": task_id, "fault": fault,
            "warmup": task_id.startswith("w-"), "ts_start": round(clock, 3), "ts_end": round(clock + latency / 1000, 3),
            **outcome["event"], "window_ms": window, "fault_rate": rate, "synthetic": True,
        })
        clock += latency / 1000 + 0.01
        if not task_id.startswith("w-"):
            classified.append({"task_id": task_id, "fault": fault, "label": outcome["label"],
                               "duplicate": outcome["duplicate"], "db_orders": outcome["db_orders"]})
        dump += [{"order_ref": f"{run}-{task_id}"} for _ in range(outcome["db_orders"])]
    for name, rows in (("events.jsonl", events), ("classified.jsonl", classified)):
        (run_dir / name).write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
    (run_dir / "db_dump.json").write_text(json.dumps(dump) + "\n", encoding="utf-8")
    env = {"commit": "synthetic", "dirty": False, "synthetic": True, "seed": seed, "policy": policy,
           "window_ms": window, "fault_rate": rate, "tasks": tasks, "warmup": warmup}
    (run_dir / "env.json").write_text(json.dumps(env, indent=2) + "\n", encoding="utf-8")


def write_results(root: Path, seeds: range = range(1, 6), tasks: int = 200, warmup: int = 10,
                  windows: tuple[int, ...] = (300,), rates: tuple[float, ...] = (0.2,)) -> None:
    """Headline runs go to root/<policy>/<seed>; sweeps to root/sensitivity/..."""
    for window in windows:
        for rate in rates:
            headline = window == 300 and math.isclose(rate, 0.2)
            if not headline and window != 300 and not math.isclose(rate, 0.2):
                continue  # one axis at a time, as in PLAN.md §1.6
            for policy in ("trust", "verify"):
                for seed in seeds:
                    base = root if headline else root / "sensitivity" / f"w{window}_f{rate}"
                    write_run(base / policy / str(seed), policy, seed, tasks, warmup, window, rate)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Write synthetic run logs (not a measurement).")
    parser.add_argument("out", type=Path)
    parser.add_argument("--sensitivity", action="store_true", help="also write the W and fault-rate sweeps")
    args = parser.parse_args(argv)
    if args.sensitivity:
        write_results(args.out, windows=(0, 100, 300, 1000), rates=(0.0, 0.1, 0.2, 0.3))
    else:
        write_results(args.out)
    print(f"synthetic logs written to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
