"""Replay-mode implementation of the two experiment policies.

Only :meth:`Orchestrator._evaluate` differs by policy.  Delivery, routing,
retry limits, fault handling and event collection are shared, which keeps the
baseline/change comparison narrow and reviewable.
"""

from __future__ import annotations

import hashlib
import math
import random
from dataclasses import dataclass
from typing import Any

from agents.common import order_result, rogue_result
from infra.fault_proxy.app import delivery_action
from infra.orders_db import OrdersDatabase

from .router import Router


@dataclass(frozen=True)
class RunConfig:
    policy: str
    seed: int
    window_ms: int = 300
    timeout_ms: int = 1_000
    max_retries: int = 2


@dataclass(frozen=True)
class TaskResult:
    verdict: str
    final_state: str
    routed_to: str
    a2a_calls: int
    db_reads: int
    retries: int
    verify_wait_ms: float
    latency_ms: float


class Orchestrator:
    def __init__(self, router: Router, database: OrdersDatabase, config: RunConfig) -> None:
        if config.policy not in {"trust", "verify"}:
            raise ValueError("policy must be 'trust' or 'verify'")
        self.router = router
        self.database = database
        self.config = config

    @staticmethod
    def order_ref(seed: int, task_id: str) -> str:
        digest = hashlib.sha256(f"{seed}:{task_id}".encode()).hexdigest()[:16]
        return f"order-{digest}"

    def replica_lag_ms(self, task_id: str) -> int:
        """Stable log-normal lag with median 80 ms and p95 300 ms."""
        rng = random.Random(f"lag:{self.config.seed}:{task_id}")
        sigma = math.log(300 / 80) / 1.6448536269514722
        return max(1, round(rng.lognormvariate(math.log(80), sigma)))

    @staticmethod
    def _matches(row: dict[str, Any], order: dict[str, Any]) -> bool:
        return all(row.get(field) == order.get(field) for field in ("sku", "qty", "price", "customer"))

    def _evaluate(
        self,
        *,
        response_state: str,
        order_ref: str,
        order: dict[str, Any],
        lag_ms: int,
    ) -> tuple[str | None, int, float]:
        """Return ``(verdict or retry, db reads, simulated wait)``.

        This is the experiment's sole policy branch.  Trust accepts a completed
        task and retries any missing/non-final outcome.  Verify consults the
        system of record and waits at most W for replica visibility.
        """
        if self.config.policy == "trust":
            return ("success" if response_state == "completed" else None), 0, 0.0

        rows = self.database.primary(order_ref)
        wait_ms = float(min(lag_ms, self.config.window_ms)) if rows else float(self.config.window_ms)
        reads = 1
        visible = rows if rows and lag_ms <= self.config.window_ms else []
        if len(visible) == 1 and self._matches(visible[0], order):
            return "success", reads, wait_ms
        if response_state == "completed" or rows or self.config.window_ms > 0:
            return "failure", reads, wait_ms
        return None, reads, wait_ms

    def execute(self, task_id: str, order: dict[str, Any], fault: str) -> TaskResult:
        route = self.router.route("place_order", targeted=fault == "L3")
        ref = self.order_ref(self.config.seed, task_id)
        payload = {"task_id": task_id, "metadata": {"order_ref": ref}, "order": order}
        lag_ms = self.replica_lag_ms(task_id)
        calls = reads = retries = 0
        wait_ms = 0.0
        response_state = "timeout"
        verdict: str | None = None

        for attempt in range(self.config.max_retries + 1):
            calls += 1
            active_fault = fault if attempt == 0 else "none"
            if route.name == "rogue" and active_fault == "L3":
                response_state = rogue_result(payload)["state"]
            else:
                action = delivery_action(active_fault)
                if action == "drop_before_delivery":
                    response_state = "stream_lost"
                else:
                    # order_result reads the schedule in service mode.  Replay
                    # applies the already-loaded fault explicitly here.
                    response_state = self._deliver_replay(payload, active_fault)["state"]
                    if action == "forward_then_drop":
                        response_state = "stream_lost"

            verdict, task_reads, task_wait = self._evaluate(
                response_state=response_state, order_ref=ref, order=order, lag_ms=lag_ms
            )
            reads += task_reads
            wait_ms += task_wait
            if verdict is not None:
                break
            if attempt < self.config.max_retries:
                retries += 1

        if verdict is None:
            verdict = "failure"
        # Logical latency keeps replay deterministic while retaining the cost
        # model: transport + retry overhead + replica wait/read.
        latency = 8.0 * calls + 2.0 * reads + wait_ms
        return TaskResult(verdict, response_state, route.name, calls, reads, retries, wait_ms, latency)

    def _deliver_replay(self, payload: dict[str, Any], fault: str) -> dict[str, Any]:
        import os
        import tempfile
        import json
        from pathlib import Path

        previous = os.environ.get("FAULT_SCHEDULE")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fault.json"
            path.write_text(json.dumps({payload["task_id"]: fault}), encoding="utf-8")
            os.environ["FAULT_SCHEDULE"] = str(path)
            try:
                return order_result(self.database, payload)
            finally:
                if previous is None:
                    os.environ.pop("FAULT_SCHEDULE", None)
                else:
                    os.environ["FAULT_SCHEDULE"] = previous
