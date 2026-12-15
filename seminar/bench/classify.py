"""Classify orchestrator outcomes against the primary orders database."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from bench.analyze import read_jsonl, write_run_summary


ORDER_FIELDS = ("sku", "qty", "price", "customer")


def _orders(path: Path) -> list[dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        data = data.get("orders")
    if not isinstance(data, list):
        raise ValueError(f"{path}: expected an order list or {{'orders': [...]}}")
    return data


def classify_run(run_dir: str | Path) -> list[dict[str, Any]]:
    run_dir = Path(run_dir)
    events = read_jsonl(run_dir / "events.jsonl")
    orders = _orders(run_dir / "db_dump.json")
    by_ref: dict[str, list[dict[str, Any]]] = {}
    for order in orders:
        by_ref.setdefault(str(order["order_ref"]), []).append(order)

    rows = []
    for event in events:
        if event.get("warmup"):
            continue
        matched = by_ref.get(str(event["order_ref"]), [])
        expected = event["requested_order"]
        exact = len(matched) == 1 and all(matched[0].get(field) == expected.get(field) for field in ORDER_FIELDS)
        if event["orchestrator_verdict"] == "success":
            label = "correct" if exact else "silent_wrong"
        else:
            label = "false_alarm" if exact else "loud_fail"
        rows.append({
            "task_id": event["task_id"],
            "fault": event["fault"],
            "label": label,
            "duplicate": len(matched) > 1,
            "db_orders": len(matched),
        })

    output = run_dir / "classified.jsonl"
    output.write_text("".join(json.dumps(row, sort_keys=True) + "\n" for row in rows), encoding="utf-8")
    write_run_summary(run_dir)
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_dir", type=Path)
    args = parser.parse_args(argv)
    classify_run(args.run_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
