"""Deterministic generation and loading of the experiment fault schedule."""

from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Iterable

FAULTS = ("L1", "L2", "L3", "F1_written", "F1_unwritten", "F2")


def generate(
    task_ids: Iterable[str],
    seed: int,
    rate: float = 0.20,
    mix: dict[str, float] | None = None,
) -> dict[str, str]:
    """Assign faults reproducibly, returning every task ID (including ``none``).

    ``F1_written`` and ``F1_unwritten`` split one F1 bucket.  The generator
    uses an exact fault count rounded to the nearest task, rather than an
    independent draw for each task, so paired policies receive an identical
    and controlled load.

    When ``mix`` is ``None`` (default), faults are dealt round-robin across
    all six labels in equal proportion.  When ``mix`` is provided it must map
    every fault label in ``FAULTS`` to a non-negative relative weight
    (at least one positive); faults are then drawn proportionally to those
    weights.
    """
    task_ids = list(task_ids)
    if not 0 <= rate <= 1:
        raise ValueError("rate must be between 0 and 1")
    schedule = {task_id: "none" for task_id in task_ids}
    count = round(len(task_ids) * rate)
    # Validate mix strictly before generating the schedule, so invalid mixes
    # are rejected even when the fault count rounds to zero.
    if mix is not None:
        missing = set(FAULTS) - set(mix)
        extra = set(mix) - set(FAULTS)
        if missing:
            raise ValueError(f"mix is missing fault labels: {sorted(missing)}")
        if extra:
            raise ValueError(f"mix contains unknown fault labels: {sorted(extra)}")
        weights = [float(mix[label]) for label in FAULTS]
        if any(w < 0 for w in weights):
            raise ValueError("mix weights must be non-negative")
        total_weight = sum(weights)
        if total_weight <= 0:
            raise ValueError("mix must have at least one positive weight")
        probs = [w / total_weight for w in weights]
    if count == 0:
        return schedule
    rng = random.Random(seed)
    selected = task_ids[:]
    rng.shuffle(selected)
    if mix is None:
        labels = list(FAULTS)
        for index, task_id in enumerate(selected[:count]):
            schedule[task_id] = labels[index % len(labels)]
    else:
        for task_id in selected[:count]:
            pick = rng.random()
            cumulative = 0.0
            chosen = FAULTS[-1]
            for label, prob in zip(FAULTS, probs):
                cumulative += prob
                if pick < cumulative:
                    chosen = label
                    break
            schedule[task_id] = chosen
    return schedule


def load(path: str | Path) -> dict[str, str]:
    """Load and validate the JSON schedule shared by all fault components."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(data, dict) or any(value not in (*FAULTS, "none") for value in data.values()):
        raise ValueError("invalid fault schedule")
    return data
