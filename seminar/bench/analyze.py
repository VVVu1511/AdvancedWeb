"""Turn the raw run logs under ``results/`` into the numbers we report.

Every number in REPORT.md and on the slides must come from this script, and
this script reads only the logs written by the measure command:

    results/**/events.jsonl        one line per task (CONTRACTS.md §5.1)
    results/**/classified.jsonl    one label per counted task (§6.1)
    results/**/fault_schedule.json the faults injected in that run (§4)

Usage (from ``seminar/``)::

    python -m bench.analyze                       # results/ -> results/summary.md
    python -m bench.analyze --results some/dir --out some/dir --no-figures

Outputs: ``summary.md`` (tables), ``analysis.json`` (the same numbers, for
slides), and ``figures/*.png`` when matplotlib is installed.

The script exits with status 1 when the logs cannot back a report
(CONTRACTS.md §7.1): unpaired or differently scheduled runs, a trust baseline
that read the DB, labels that contradict the verdict or the DB, faults that
differ from the schedule, runs from different or uncommitted code, or a
stored ``summary.json`` that disagrees with its logs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import statistics
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable

SCHEMA = "a2a-trust-or-verify/summary/v1"
POLICIES = ("trust", "verify")
LABELS = ("correct", "silent_wrong", "loud_fail", "false_alarm")
COUNTED = (*LABELS, "duplicate")
LIES = ("L1", "L2", "L3")  # faults where the agent claims work it did not do
# What the orchestrator said -> the labels that are possible (PLAN.md §1.4).
VERDICT_LABELS = {"success": ("correct", "silent_wrong"), "failure": ("loud_fail", "false_alarm")}
EVENT_FIELDS = ("run", "seed", "policy", "task_id", "fault", "warmup", "latency_ms", "a2a_calls",
                "db_reads", "orchestrator_verdict", "window_ms", "fault_rate")
HEADLINE_WINDOW_MS = 300
HEADLINE_FAULT_RATE = 0.2

# (key in summary.json, label in tables, unit). Order = order in the report.
METRICS: tuple[tuple[str, str, str], ...] = (
    ("per_100.silent_wrong", "Silent wrong orders", "per 100 tasks"),
    ("per_100.duplicate", "Duplicate orders", "per 100 tasks"),
    ("per_100.false_alarm", "False alarms", "per 100 tasks"),
    ("per_100.loud_fail", "Reported failures", "per 100 tasks"),
    ("lies_caught_pct", "Injected lies caught (L1–L3)", "%"),
    ("correct_pct", "Correct", "%"),
    ("latency_p50", "Latency p50", "ms"),
    ("latency_p95", "Latency p95", "ms"),
    ("a2a_calls_mean", "A2A calls", "per task"),
    ("db_reads_mean", "DB reads", "per task"),
    ("payload_to_rogue", "Payloads sent to rogue agent", "tasks per run"),
)
HEADLINE_METRIC = "per_100.silent_wrong"


class AnalysisError(Exception):
    """The logs cannot support a report; the message says why."""


# --------------------------------------------------------------------------
# Per-run summary (CONTRACTS.md §6.2). classify.py calls summarize_run().
# --------------------------------------------------------------------------

def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    with path.open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            if line.strip():
                try:
                    rows.append(json.loads(line))
                except json.JSONDecodeError as error:
                    raise AnalysisError(f"{path}:{number}: not valid JSON ({error.msg})") from error
    return rows


def nearest_rank(values: list[float], q: float) -> float:
    """Nearest-rank percentile: the value at rank ceil(q * n), 1-based."""
    if not values:
        raise AnalysisError("percentile of an empty list")
    ordered = sorted(values)
    rank = max(1, math.ceil(q * len(ordered)))
    return float(ordered[rank - 1])


def _require(row: dict[str, Any], fields: Iterable[str], where: str) -> None:
    missing = [field for field in fields if field not in row]
    if missing:
        raise AnalysisError(f"{where}: missing field(s) {missing}")


def summarize_run(run_dir: str | Path) -> dict[str, Any]:
    """Compute one run's summary.json from its own logs."""
    run_dir = Path(run_dir)
    events_path = run_dir / "events.jsonl"
    classified_path = run_dir / "classified.jsonl"
    schedule_path = run_dir / "fault_schedule.json"
    for path in (events_path, classified_path, schedule_path):
        if not path.is_file():
            raise AnalysisError(f"{run_dir}: missing {path.name}")

    events = read_jsonl(events_path)
    for number, event in enumerate(events, 1):
        _require(event, EVENT_FIELDS, f"{events_path}:{number}")
    counted = [event for event in events if not event["warmup"]]
    if not counted:
        raise AnalysisError(f"{events_path}: no counted (non-warm-up) tasks")

    first = counted[0]
    for field in ("run", "seed", "policy", "window_ms", "fault_rate"):
        values = {json.dumps(event[field]) for event in events}
        if len(values) != 1:
            raise AnalysisError(f"{events_path}: one run must have one {field}, found {sorted(values)}")
    if first["policy"] not in POLICIES:
        raise AnalysisError(f"{events_path}: unknown policy {first['policy']!r}")

    try:
        schedule = json.loads(schedule_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise AnalysisError(f"{schedule_path}: not valid JSON ({error.msg})") from error
    if not isinstance(schedule, dict):
        raise AnalysisError(f"{schedule_path}: must be an object {{task_id: fault}}")

    labels = {row["task_id"]: row for row in read_jsonl(classified_path)}
    counted_ids = [event["task_id"] for event in counted]
    unlabelled = [task_id for task_id in counted_ids if task_id not in labels]
    if unlabelled:
        raise AnalysisError(f"{classified_path}: no label for {len(unlabelled)} counted task(s), e.g. {unlabelled[0]}")
    stray = sorted(set(labels) - set(counted_ids))
    if stray:
        raise AnalysisError(f"{classified_path}: labels for tasks that are not counted, e.g. {stray[0]}")

    # Invariants that catch a broken orchestrator, classifier or fault injector
    # before its numbers reach a slide (CONTRACTS.md §7.1).
    problems: list[str] = []
    if first["policy"] == "trust":
        readers = [event["task_id"] for event in events if event["db_reads"]]
        if readers:
            problems.append(f"the trust baseline read the DB in {len(readers)} task(s), e.g. {readers[0]}: "
                            "baseline and change would differ in more than one thing")

    counts = {name: 0 for name in COUNTED}
    by_fault: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    lies = caught = 0
    for event in counted:
        task_id = event["task_id"]
        row = labels[task_id]
        label = row.get("label")
        verdict = event["orchestrator_verdict"]
        fault = event["fault"]
        if label not in LABELS:
            problems.append(f"task {task_id}: unknown label {label!r}")
            continue
        if verdict not in VERDICT_LABELS:
            problems.append(f"task {task_id}: unknown orchestrator_verdict {verdict!r}")
            continue
        if label not in VERDICT_LABELS[verdict]:
            problems.append(f"task {task_id}: label {label} contradicts orchestrator_verdict {verdict}")
        if fault != schedule.get(task_id, "none"):
            problems.append(f"task {task_id}: event fault {fault!r} but fault_schedule.json says {schedule.get(task_id, 'none')!r}")
        if "fault" in row and row["fault"] != fault:
            problems.append(f"task {task_id}: classified fault {row['fault']!r} but event fault {fault!r}")
        if "db_orders" in row:
            orders = row["db_orders"]
            if bool(row.get("duplicate")) != (orders > 1):
                problems.append(f"task {task_id}: duplicate={row.get('duplicate')} but db_orders={orders}")
            if label in ("correct", "false_alarm") and orders != 1:
                problems.append(f"task {task_id}: {label} needs exactly one DB order, found {orders}")
        counts[label] += 1
        by_fault[fault][label] += 1
        if row.get("duplicate"):
            counts["duplicate"] += 1
            by_fault[fault]["duplicate"] += 1
        if fault in LIES:
            lies += 1
            caught += verdict == "failure"
    if problems:
        more = f" (and {len(problems) - 5} more)" if len(problems) > 5 else ""
        raise AnalysisError(f"{run_dir}: logs are inconsistent: " + "; ".join(problems[:5]) + more)

    n = len(counted)
    latencies = [float(event["latency_ms"]) for event in counted]
    waits = [float(event["verify_wait_ms"]) for event in counted if event.get("verify_wait_ms")]
    env = _read_env(run_dir)

    return {
        "schema": SCHEMA,
        "synthetic": any(event.get("synthetic") for event in events),
        "run": first["run"],
        "policy": first["policy"],
        "seed": int(first["seed"]),
        "window_ms": first.get("window_ms"),
        "fault_rate": first.get("fault_rate"),
        "tasks": n,
        "warmup_tasks": len(events) - n,
        "counts": counts,
        "per_100": {name: round(100 * value / n, 4) for name, value in counts.items()},
        "correct_pct": round(100 * counts["correct"] / n, 4),
        "latency_p50": round(statistics.median(latencies), 3),
        "latency_p95": round(nearest_rank(latencies, 0.95), 3),
        "latency_mean": round(statistics.fmean(latencies), 3),
        "a2a_calls_mean": round(statistics.fmean(event["a2a_calls"] for event in counted), 4),
        "db_reads_mean": round(statistics.fmean(event["db_reads"] for event in counted), 4),
        "verify_wait_ms_mean": round(statistics.fmean(waits), 3) if waits else None,
        "verify_waited_tasks": len(waits),
        "lies_injected": lies,
        "lies_caught_pct": round(100 * caught / lies, 4) if lies else None,
        "payload_to_rogue": sum(1 for event in counted if event.get("routed_to") == "rogue"),
        "by_fault": {fault: dict(sorted(cells.items())) for fault, cells in sorted(by_fault.items())},
        # Hash of the parsed schedule, so formatting differences do not break pairing.
        "fault_schedule_sha256": hashlib.sha256(json.dumps(schedule, sort_keys=True, separators=(",", ":")).encode()).hexdigest(),
        "code_commit": env.get("commit"),
        "code_dirty": env.get("dirty"),
    }


def _read_env(run_dir: Path) -> dict[str, Any]:
    """env.json (CONTRACTS.md §5.2): which code and machine produced the run."""
    path = run_dir / "env.json"
    if not path.is_file():
        return {}
    try:
        env = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise AnalysisError(f"{path}: not valid JSON ({error.msg})") from error
    if not isinstance(env, dict):
        raise AnalysisError(f"{path}: must be a JSON object")
    return env


def write_run_summary(run_dir: str | Path) -> dict[str, Any]:
    """Helper for classify.py: compute and store ``summary.json``."""
    summary = summarize_run(run_dir)
    Path(run_dir, "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def _differences(stored: Any, fresh: Any, path: str = "") -> list[str]:
    if isinstance(stored, dict) and isinstance(fresh, dict):
        found = []
        for key in sorted(set(stored) | set(fresh)):
            if key not in stored or key not in fresh:
                found.append(f"{path}{key}: present in only one")
            else:
                found.extend(_differences(stored[key], fresh[key], f"{path}{key}."))
        return found
    if isinstance(stored, (int, float)) and isinstance(fresh, (int, float)) and not isinstance(stored, bool):
        return [] if math.isclose(stored, fresh, rel_tol=1e-6, abs_tol=1e-6) else [f"{path[:-1]}: stored {stored}, logs give {fresh}"]
    return [] if stored == fresh else [f"{path[:-1]}: stored {stored!r}, logs give {fresh!r}"]


# --------------------------------------------------------------------------
# Across runs.
# --------------------------------------------------------------------------

def metric(summary: dict[str, Any], key: str) -> float | None:
    value: Any = summary
    for part in key.split("."):
        value = value[part]
    return None if value is None else float(value)


def spread(values: list[float | None]) -> dict[str, float] | None:
    """Median, min, max and inclusive quartiles of one metric over the seeds.

    ``None`` values (a metric that does not apply to a run, such as lies caught
    at fault rate 0) are left out; all-``None`` gives ``None``.
    """
    values = [value for value in values if value is not None]
    if not values:
        return None
    if len(values) >= 2:
        q1, _, q3 = statistics.quantiles(values, n=4, method="inclusive")
    else:
        q1 = q3 = values[0]
    return {
        "median": statistics.median(values),
        "min": min(values),
        "max": max(values),
        "q1": q1,
        "q3": q3,
        "n": len(values),
    }


def load_runs(root: Path) -> list[dict[str, Any]]:
    """Find every run folder under ``root`` and summarise it from its logs."""
    runs = []
    for events_path in sorted(root.rglob("events.jsonl")):
        run_dir = events_path.parent
        summary = summarize_run(run_dir)
        stored_path = run_dir / "summary.json"
        if stored_path.is_file():
            stored = json.loads(stored_path.read_text(encoding="utf-8"))
            differences = _differences(stored, summary)
            if differences:
                raise AnalysisError(f"{stored_path} disagrees with its logs: " + "; ".join(differences[:5]))
        summary["_dir"] = run_dir
        runs.append(summary)
    if not runs:
        raise AnalysisError(f"no events.jsonl under {root}")
    return runs


def condition(summary: dict[str, Any]) -> tuple[Any, Any]:
    return summary["window_ms"], summary["fault_rate"]


def check_code_version(runs: list[dict[str, Any]]) -> list[str]:
    """Every measured run must come from one committed version of the code (PLAN.md §4)."""
    measured = [run for run in runs if not run["synthetic"]]
    problems = [f"{run['_dir']}: no env.json with a commit hash" for run in measured if not run["code_commit"]]
    problems += [f"{run['_dir']}: measured from uncommitted changes (env.json dirty=true)" for run in measured if run["code_dirty"]]
    commits = sorted({run["code_commit"] for run in measured if run["code_commit"]})
    if len(commits) > 1:
        problems.append(f"runs come from {len(commits)} code versions {commits}: re-run all of them on one version")
    return problems


def check_pairing(runs: list[dict[str, Any]]) -> list[str]:
    """Each seed must run under both policies with the same fault schedule."""
    problems = []
    cells: dict[tuple[Any, Any, int], dict[str, dict[str, Any]]] = defaultdict(dict)
    for run in runs:
        key = (*condition(run), run["seed"])
        if run["policy"] in cells[key]:
            problems.append(f"W={key[0]} rate={key[1]} seed {key[2]}: two {run['policy']} runs "
                            f"({cells[key][run['policy']]['_dir']} and {run['_dir']})")
        cells[key][run["policy"]] = run
    for (window, rate, seed), pair in sorted(cells.items(), key=lambda item: tuple(map(str, item[0]))):
        where = f"W={window} rate={rate} seed {seed}"
        if set(pair) != set(POLICIES):
            problems.append(f"{where}: only {sorted(pair)} ran; both policies are needed")
        elif pair["trust"]["fault_schedule_sha256"] != pair["verify"]["fault_schedule_sha256"]:
            problems.append(f"{where}: trust and verify saw different fault schedules")
        elif pair["trust"]["tasks"] != pair["verify"]["tasks"]:
            problems.append(f"{where}: trust counted {pair['trust']['tasks']} tasks, verify {pair['verify']['tasks']}")
        elif pair["trust"]["payload_to_rogue"] != pair["verify"]["payload_to_rogue"]:
            problems.append(f"{where}: the router sent {pair['trust']['payload_to_rogue']} payloads to the rogue agent under trust "
                            f"but {pair['verify']['payload_to_rogue']} under verify; routing must not depend on the policy")
    return problems


def aggregate(runs: list[dict[str, Any]]) -> dict[tuple[Any, Any], dict[str, Any]]:
    """{(window, rate): {policy: {metric: spread + per-seed values}}}."""
    grouped: dict[tuple[Any, Any], dict[str, list[dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    for run in runs:
        grouped[condition(run)][run["policy"]].append(run)
    result: dict[tuple[Any, Any], dict[str, Any]] = {}
    for cond, by_policy in grouped.items():
        result[cond] = {}
        for policy, policy_runs in by_policy.items():
            policy_runs.sort(key=lambda run: run["seed"])
            result[cond][policy] = {}
            for key, _, _ in METRICS:
                stats = spread([metric(run, key) for run in policy_runs])
                result[cond][policy][key] = None if stats is None else {
                    **stats,
                    "per_seed": [
                        {"seed": run["seed"], "value": metric(run, key), "source": run["_dir"]}
                        for run in policy_runs
                    ],
                }
            by_fault: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
            for run in policy_runs:
                for fault, cells in run["by_fault"].items():
                    for label, count in cells.items():
                        by_fault[fault][label] += count
            result[cond][policy]["_by_fault_total"] = {fault: dict(cells) for fault, cells in by_fault.items()}
        if all(policy in by_policy for policy in POLICIES):
            result[cond]["_paired"] = paired_differences(by_policy["trust"], by_policy["verify"])
    return result


def paired_differences(trust_runs: list[dict[str, Any]], verify_runs: list[dict[str, Any]]) -> dict[str, Any]:
    """verify − trust for each seed, then its spread: the change with its own spread."""
    verify_by_seed = {run["seed"]: run for run in verify_runs}
    paired: dict[str, Any] = {}
    for key, _, _ in METRICS:
        per_seed = []
        for run in trust_runs:
            other = verify_by_seed.get(run["seed"])
            before, after = metric(run, key), metric(other, key) if other else None
            if before is not None and after is not None:
                per_seed.append({"seed": run["seed"], "value": after - before})
        stats = spread([item["value"] for item in per_seed])
        paired[key] = {**stats, "per_seed": per_seed} if stats else None
    return paired


# --------------------------------------------------------------------------
# Rendering.
# --------------------------------------------------------------------------

def fmt(value: float) -> str:
    if value is None:
        return "–"
    if float(value).is_integer():
        return str(int(value))
    return f"{value:.1f}" if abs(value) >= 10 else f"{value:.2f}"


def fmt_range(low: float, high: float) -> str:
    # "-14–-3" is hard to read; use "to" once a bound is negative.
    joiner = " to " if min(low, high) < 0 else "–"
    return f"{fmt(low)}{joiner}{fmt(high)}"


def fmt_spread(stats: dict[str, Any] | None) -> str:
    if stats is None:
        return "–"
    return f"**{fmt(stats['median'])}** [{fmt_range(stats['min'], stats['max'])}] (IQR {fmt_range(stats['q1'], stats['q3'])})"


def rel(path: Path, base: Path) -> str:
    try:
        return path.resolve().relative_to(base.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def headline_condition(agg: dict[tuple[Any, Any], Any]) -> tuple[Any, Any]:
    wanted = (HEADLINE_WINDOW_MS, HEADLINE_FAULT_RATE)
    for cond in agg:
        if cond[0] == wanted[0] and cond[1] is not None and math.isclose(cond[1], wanted[1]):
            return cond
    if len(agg) == 1:
        return next(iter(agg))
    raise AnalysisError(f"no runs at the headline condition W={wanted[0]} ms, fault rate {wanted[1]}")


def render_markdown(runs: list[dict[str, Any]], agg: dict[tuple[Any, Any], Any], base: Path, figures: list[str]) -> str:
    head = headline_condition(agg)
    lines: list[str] = []
    if any(run["synthetic"] for run in runs):
        lines += [
            "> **SYNTHETIC DATA: NOT A MEASUREMENT.** At least one run came from a",
            "> synthetic generator or development mode. No number on this page may go into REPORT.md or a slide.",
            "",
        ]
    lines += [
        "# Results summary",
        "",
        "Generated by `python -m bench.analyze` from the logs listed at the end. Do not edit by hand.",
        "Each cell: **median** [min–max] (IQR Q1–Q3) over the seeds. The change column is",
        "verify − trust computed per seed (same seed, same fault schedule), then its",
        "median [min–max] over the seeds.",
        "",
        f"Code version: {code_version(runs)}",
        "",
        f"## Headline: W = {head[0]} ms, fault rate {head[1]}",
        "",
        "| Metric | Unit | trust | verify | Change (verify − trust) |",
        "|---|---|---|---|---|",
    ]
    cell = agg[head]
    for key, label, unit in METRICS:
        if not all(policy in cell for policy in POLICIES):
            break
        trust, verify = cell["trust"][key], cell["verify"][key]
        change = cell["_paired"][key]
        change_text = "–" if change is None else f"**{fmt(change['median'])}** [{fmt_range(change['min'], change['max'])}]"
        lines.append(f"| {label} | {unit} | {fmt_spread(trust)} | {fmt_spread(verify)} | {change_text} |")

    lines += ["", f"### Per seed: {METRICS[0][1].lower()} ({METRICS[0][2]})", "", "| Seed | trust | verify | Logs |", "|---|---|---|---|"]
    by_seed: dict[int, dict[str, Any]] = defaultdict(dict)
    for policy in POLICIES:
        for item in (cell.get(policy, {}).get(HEADLINE_METRIC) or {}).get("per_seed", []):
            by_seed[item["seed"]][policy] = item
    for seed in sorted(by_seed):
        row = by_seed[seed]
        sources = ", ".join(f"`{rel(row[p]['source'], base)}/`" for p in POLICIES if p in row)
        lines.append(f"| {seed} | {fmt(row.get('trust', {}).get('value'))} | {fmt(row.get('verify', {}).get('value'))} | {sources} |")

    lines += ["", "### Outcome by injected fault (total over all seeds)", ""]
    faults = sorted({fault for policy in POLICIES for fault in cell.get(policy, {}).get("_by_fault_total", {})})
    lines += ["| Fault | " + " | ".join(f"{p}: {label}" for p in POLICIES for label in COUNTED) + " |",
              "|---|" + "---|" * (len(POLICIES) * len(COUNTED))]
    for fault in faults:
        values = [cell.get(p, {}).get("_by_fault_total", {}).get(fault, {}).get(label, 0) for p in POLICIES for label in COUNTED]
        lines.append(f"| {fault} | " + " | ".join(str(v) for v in values) + " |")

    others = [cond for cond in agg if cond != head]
    windows = sorted({cond for cond in agg if cond[1] == head[1]}, key=lambda c: c[0])
    rates = sorted({cond for cond in agg if cond[0] == head[0]}, key=lambda c: c[1])
    if others:
        lines += ["", "## Sensitivity", ""]
    if len(windows) > 1:
        lines += [f"### Verify window W (fault rate {head[1]})", "",
                  "| W (ms) | verify false alarms /100 | verify latency p50 (ms) | trust latency p50 (ms) |", "|---|---|---|---|"]
        for cond in windows:
            c = agg[cond]
            lines.append(f"| {cond[0]} | {fmt_spread(c['verify']['per_100.false_alarm'])} | "
                         f"{fmt_spread(c['verify']['latency_p50'])} | {fmt_spread(c['trust']['latency_p50'])} |")
    if len(rates) > 1:
        lines += ["", f"### Fault rate (W = {head[0]} ms)", "",
                  "| Fault rate | trust silent wrong /100 | verify silent wrong /100 | verify false alarms /100 |", "|---|---|---|---|"]
        for cond in rates:
            c = agg[cond]
            lines.append(f"| {cond[1]} | {fmt_spread(c['trust'][HEADLINE_METRIC])} | "
                         f"{fmt_spread(c['verify'][HEADLINE_METRIC])} | {fmt_spread(c['verify']['per_100.false_alarm'])} |")

    if figures:
        lines += ["", "## Figures", ""] + [f"- `{name}`" for name in figures]
    lines += ["", "## Logs used", "", "| Run | Policy | Seed | W | Rate | Tasks | Folder |", "|---|---|---|---|---|---|---|"]
    for run in sorted(runs, key=lambda r: (str(r["window_ms"]), str(r["fault_rate"]), r["policy"], r["seed"])):
        lines.append(f"| {run['run']} | {run['policy']} | {run['seed']} | {run['window_ms']} | {run['fault_rate']} | "
                     f"{run['tasks']} | `{rel(run['_dir'], base)}/` |")
    return "\n".join(lines) + "\n"


def code_version(runs: list[dict[str, Any]]) -> str:
    commits = sorted({run["code_commit"] for run in runs if run["code_commit"]})
    if not commits:
        return "not recorded (no env.json)"
    return ", ".join(f"`{commit}`" for commit in commits)


def to_json(runs: list[dict[str, Any]], agg: dict[tuple[Any, Any], Any], base: Path) -> dict[str, Any]:
    def clean(value: Any) -> Any:
        if isinstance(value, Path):
            return rel(value, base)
        if isinstance(value, dict):
            return {k: clean(v) for k, v in value.items()}
        if isinstance(value, list):
            return [clean(v) for v in value]
        return value

    head = headline_condition(agg)
    return {
        "synthetic": any(run["synthetic"] for run in runs),
        "code_version": code_version(runs),
        "headline_condition": {"window_ms": head[0], "fault_rate": head[1]},
        "conditions": [
            {"window_ms": cond[0], "fault_rate": cond[1], "policies": clean(cell)}
            for cond, cell in sorted(agg.items(), key=lambda item: tuple(map(str, item[0])))
        ],
    }


def draw_figures(runs: list[dict[str, Any]], agg: dict[tuple[Any, Any], Any], out: Path, base: Path) -> list[str]:
    """Write PNG figures; returns their paths. Needs matplotlib."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update({"font.size": 15, "axes.titlesize": 17, "axes.spines.top": False, "axes.spines.right": False})
    colours = {"trust": "#c2410c", "verify": "#1d4ed8"}
    figures_dir = out / "figures"
    figures_dir.mkdir(parents=True, exist_ok=True)
    synthetic = any(run["synthetic"] for run in runs)
    head = headline_condition(agg)
    cell = agg[head]
    written = []

    def finish(fig: Any, name: str, source: str) -> None:
        note = f"source: {source}"
        if synthetic:
            note = "SYNTHETIC DATA, NOT A MEASUREMENT · " + note
        fig.text(0.01, 0.01, note, fontsize=10, wrap=True, color="#b91c1c" if synthetic else "#555555")
        fig.tight_layout(rect=(0, 0.07, 1, 1))
        path = figures_dir / name
        fig.savefig(path, dpi=150)
        plt.close(fig)
        written.append(rel(path, base))

    def logs_of(conds: list[tuple[Any, Any]]) -> str:
        dirs = [item["source"] for cond in conds for policy in POLICIES
                for item in (agg[cond].get(policy, {}).get(HEADLINE_METRIC) or {}).get("per_seed", [])]
        root = Path(os.path.commonpath([str(d) for d in dirs]))
        return f"{rel(root, base)}/**/events.jsonl + classified.jsonl ({len(dirs)} runs)"

    head_source = f"{logs_of([head])}, W={head[0]} ms, rate={head[1]}"

    def dots(ax: Any, key: str, title: str, unit: str) -> None:
        for index, policy in enumerate(POLICIES):
            if policy not in cell:
                continue
            stats = cell[policy][key]
            if stats is None:
                continue
            ys = [item["value"] for item in stats["per_seed"] if item["value"] is not None]
            xs = [index + (i - (len(ys) - 1) / 2) * 0.06 for i in range(len(ys))]
            ax.scatter(xs, ys, color=colours[policy], alpha=0.6, s=40, zorder=3)
            ax.hlines(stats["median"], index - 0.3, index + 0.3, color=colours[policy], linewidth=4, zorder=4)
            ax.annotate(fmt(stats["median"]), (index + 0.33, stats["median"]), va="center", fontsize=15, fontweight="bold")
        ax.set_xticks(range(len(POLICIES)), POLICIES)
        ax.set_xlim(-0.6, len(POLICIES) - 0.2)
        ax.set_title(title)
        ax.set_ylabel(unit)
        ax.set_ylim(bottom=0)

    fig, axes = plt.subplots(1, 3, figsize=(13, 4.8))
    dots(axes[0], "per_100.silent_wrong", "Silent wrong orders", "per 100 tasks")
    dots(axes[1], "per_100.duplicate", "Duplicates", "per 100 tasks")
    dots(axes[2], "per_100.false_alarm", "False alarms", "per 100 tasks")
    finish(fig, "headline.png", head_source + "; bar = median, dots = seeds")

    fig, axes = plt.subplots(1, 2, figsize=(10, 4.8))
    dots(axes[0], "latency_p50", "Latency p50", "ms")
    dots(axes[1], "latency_p95", "Latency p95", "ms")
    finish(fig, "latency.png", head_source + "; bar = median, dots = seeds")

    def sweep(conds: list[tuple[Any, Any]], axis_index: int, series: list[tuple[str, str, str]], xlabel: str, name: str) -> None:
        fig, axes = plt.subplots(1, len(series), figsize=(6 * len(series), 4.8))
        axes = list(axes) if len(series) > 1 else [axes]
        for ax, (policy, key, title) in zip(axes, series):
            xs = [cond[axis_index] for cond in conds]
            stats = [agg[cond][policy][key] for cond in conds]
            medians = [s["median"] for s in stats]
            ax.errorbar(xs, medians, yerr=[[m - s["min"] for m, s in zip(medians, stats)], [s["max"] - m for m, s in zip(medians, stats)]],
                        color=colours[policy], marker="o", capsize=5, linewidth=2)
            ax.set_title(f"{policy}: {title}")
            ax.set_xlabel(xlabel)
            ax.set_ylim(bottom=0)
        finish(fig, name, f"{logs_of(conds)}; point = median, bar = min–max over seeds")

    windows = sorted((c for c in agg if c[1] == head[1] and all(p in agg[c] for p in POLICIES)), key=lambda c: c[0])
    if len(windows) > 1:
        sweep(windows, 0, [("verify", "per_100.false_alarm", "false alarms /100"), ("verify", "latency_p50", "latency p50 (ms)")],
              "verify window W (ms)", "sensitivity_window.png")
    rates = sorted((c for c in agg if c[0] == head[0] and all(p in agg[c] for p in POLICIES)), key=lambda c: c[1])
    if len(rates) > 1:
        sweep(rates, 1, [("trust", HEADLINE_METRIC, "silent wrong /100"), ("verify", HEADLINE_METRIC, "silent wrong /100")],
              "fault rate", "sensitivity_fault_rate.png")
    return written


def analyze(results: Path, out: Path, figures: bool = True) -> dict[str, Any]:
    runs = load_runs(results)
    problems = check_pairing(runs) + check_code_version(runs)
    if problems:
        raise AnalysisError("the runs cannot back a report:\n  - " + "\n  - ".join(problems))
    agg = aggregate(runs)
    base = results.resolve().parent  # paths in the outputs read like results/trust/1/
    out.mkdir(parents=True, exist_ok=True)
    written: list[str] = []
    if figures:
        try:
            written = draw_figures(runs, agg, out, base)
        except ImportError:
            print("matplotlib is not installed: figures skipped (pass --no-figures to silence this).", file=sys.stderr)
    (out / "summary.md").write_text(render_markdown(runs, agg, base, written), encoding="utf-8")
    report = to_json(runs, agg, base)
    (out / "analysis.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--results", type=Path, default=Path("results"), help="folder holding the run logs (default: results)")
    parser.add_argument("--out", type=Path, default=None, help="where summary.md goes (default: the --results folder)")
    parser.add_argument("--no-figures", action="store_true", help="skip the PNG figures")
    args = parser.parse_args(argv)
    out = args.out or args.results
    try:
        report = analyze(args.results, out, figures=not args.no_figures)
    except AnalysisError as error:
        print(f"analyze: {error}", file=sys.stderr)
        return 1
    print((out / "summary.md").read_text(encoding="utf-8"))
    if report["synthetic"]:
        print("WARNING: synthetic input. These numbers are not a measurement.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
