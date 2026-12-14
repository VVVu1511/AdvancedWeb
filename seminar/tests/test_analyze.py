import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from bench import analyze
from bench.fake_results import write_results, write_run


def event(task_id, latency, *, warmup=False, policy="trust", seed=1, fault="none", verdict="success", **extra):
    return {
        "run": f"{policy}-s{seed}", "seed": seed, "policy": policy, "task_id": task_id, "fault": fault,
        "warmup": warmup, "latency_ms": latency, "a2a_calls": 1, "db_reads": 0,
        "orchestrator_verdict": verdict, "window_ms": 300, "fault_rate": 0.2, **extra,
    }


def write_jsonl(path, rows):
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def edit_jsonl(path, change):
    rows = read_jsonl(path)
    change(rows)
    write_jsonl(path, rows)


class AnalyzeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def hand_run(self):
        run = self.tmp / "trust" / "1"
        run.mkdir(parents=True)
        write_jsonl(run / "events.jsonl", [
            event("w-0", 999.0, warmup=True),
            event("t-0", 10.0),
            event("t-1", 20.0, fault="L3", routed_to="rogue"),
            event("t-2", 30.0, fault="F1_written"),
            event("t-3", 40.0),
        ])
        write_jsonl(run / "classified.jsonl", [
            {"task_id": "t-0", "fault": "none", "label": "correct", "duplicate": False, "db_orders": 1},
            {"task_id": "t-1", "fault": "L3", "label": "silent_wrong", "duplicate": False, "db_orders": 0},
            {"task_id": "t-2", "fault": "F1_written", "label": "silent_wrong", "duplicate": True, "db_orders": 2},
            {"task_id": "t-3", "fault": "none", "label": "correct", "duplicate": False, "db_orders": 1},
        ])
        (run / "fault_schedule.json").write_text('{"t-1": "L3", "t-2": "F1_written"}', encoding="utf-8")
        return run

    def paired_runs(self, tasks=40):
        for policy in ("trust", "verify"):
            for seed in (1, 2):
                write_run(self.tmp / policy / str(seed), policy, seed, tasks=tasks, warmup=2, window=300, rate=0.2)

    def assert_rejected(self, pattern):
        with self.assertRaisesRegex(analyze.AnalysisError, pattern):
            analyze.analyze(self.tmp, self.tmp, figures=False)

    # ---- per-run summary -------------------------------------------------

    def test_nearest_rank_percentile(self):
        values = list(range(1, 21))
        self.assertEqual(analyze.nearest_rank(values, 0.95), 19)
        self.assertEqual(analyze.nearest_rank(values, 0.5), 10)
        self.assertEqual(analyze.nearest_rank([7], 0.95), 7)

    def test_run_summary_counts_labels_and_skips_warmup(self):
        summary = analyze.summarize_run(self.hand_run())
        self.assertEqual(summary["tasks"], 4)
        self.assertEqual(summary["warmup_tasks"], 1)
        self.assertEqual(summary["counts"], {"correct": 2, "silent_wrong": 2, "loud_fail": 0, "false_alarm": 0, "duplicate": 1})
        self.assertEqual(summary["per_100"]["silent_wrong"], 50.0)
        self.assertEqual(summary["per_100"]["duplicate"], 25.0)
        self.assertEqual(summary["latency_p50"], 25.0)  # the 999 ms warm-up task is not counted
        self.assertEqual(summary["latency_p95"], 40.0)
        self.assertEqual(summary["payload_to_rogue"], 1)
        self.assertEqual(summary["by_fault"]["F1_written"], {"duplicate": 1, "silent_wrong": 1})
        self.assertEqual((summary["lies_injected"], summary["lies_caught_pct"]), (1, 0.0))
        self.assertIsNone(summary["code_commit"])
        self.assertFalse(summary["synthetic"])

    def test_missing_field_is_named(self):
        run = self.hand_run()
        edit_jsonl(run / "events.jsonl", lambda rows: rows[1].pop("window_ms"))
        with self.assertRaisesRegex(analyze.AnalysisError, r"missing field\(s\) \['window_ms'\]"):
            analyze.summarize_run(run)

    def test_missing_label_is_an_error(self):
        run = self.hand_run()
        write_jsonl(run / "classified.jsonl", [{"task_id": "t-0", "label": "correct"}])
        with self.assertRaisesRegex(analyze.AnalysisError, "no label"):
            analyze.summarize_run(run)

    def test_unknown_label_is_an_error(self):
        run = self.hand_run()
        edit_jsonl(run / "classified.jsonl", lambda rows: rows[0].update(label="ok"))
        with self.assertRaisesRegex(analyze.AnalysisError, "unknown label"):
            analyze.summarize_run(run)

    def test_label_must_agree_with_verdict(self):
        run = self.hand_run()
        edit_jsonl(run / "classified.jsonl", lambda rows: rows[0].update(label="false_alarm"))
        with self.assertRaisesRegex(analyze.AnalysisError, "contradicts orchestrator_verdict success"):
            analyze.summarize_run(run)

    def test_label_must_agree_with_db(self):
        run = self.hand_run()
        edit_jsonl(run / "classified.jsonl", lambda rows: rows[0].update(db_orders=2))
        with self.assertRaisesRegex(analyze.AnalysisError, "duplicate=False but db_orders=2"):
            analyze.summarize_run(run)

    def test_fault_must_match_schedule(self):
        run = self.hand_run()
        edit_jsonl(run / "events.jsonl", lambda rows: rows[1].update(fault="L1"))
        with self.assertRaisesRegex(analyze.AnalysisError, "fault_schedule.json says 'none'"):
            analyze.summarize_run(run)

    def test_trust_baseline_must_not_read_db(self):
        run = self.hand_run()
        edit_jsonl(run / "events.jsonl", lambda rows: rows[2].update(db_reads=1))
        with self.assertRaisesRegex(analyze.AnalysisError, "trust baseline read the DB"):
            analyze.summarize_run(run)

    def test_stored_summary_must_match_logs(self):
        run = self.hand_run()
        stored = analyze.write_run_summary(run)
        self.assertEqual(len(analyze.load_runs(self.tmp)), 1)
        stored["counts"]["silent_wrong"] = 0
        (run / "summary.json").write_text(json.dumps(stored), encoding="utf-8")
        with self.assertRaisesRegex(analyze.AnalysisError, "disagrees with its logs"):
            analyze.load_runs(self.tmp)

    # ---- across runs -----------------------------------------------------

    def test_spread_reports_median_range_and_iqr(self):
        stats = analyze.spread([12.0, 10.0, 14.0, 11.0, 13.0])
        self.assertEqual((stats["median"], stats["min"], stats["max"]), (12.0, 10.0, 14.0))
        self.assertEqual((stats["q1"], stats["q3"]), (11.0, 13.0))
        self.assertIsNone(analyze.spread([None, None]))

    def test_pairing_rejects_different_schedules_and_missing_policy(self):
        self.paired_runs()
        self.assertEqual(analyze.check_pairing(analyze.load_runs(self.tmp)), [])

        schedule = self.tmp / "verify" / "1" / "fault_schedule.json"
        schedule.write_text(json.dumps(json.loads(schedule.read_text())), encoding="utf-8")  # same content, new format
        self.assertEqual(analyze.check_pairing(analyze.load_runs(self.tmp)), [])

        # A different schedule must be refused even when each run is self-consistent.
        data = json.loads(schedule.read_text())
        changed = next(task for task, fault in data.items() if fault != "none")
        data[changed] = "none"
        schedule.write_text(json.dumps(data), encoding="utf-8")
        edit_jsonl(self.tmp / "verify" / "1" / "events.jsonl",
                   lambda rows: [row.update(fault="none") for row in rows if row["task_id"] == changed])
        edit_jsonl(self.tmp / "verify" / "1" / "classified.jsonl",
                   lambda rows: [row.update(fault="none") for row in rows if row["task_id"] == changed])
        problems = analyze.check_pairing(analyze.load_runs(self.tmp))
        self.assertTrue(any("different fault schedules" in p for p in problems), problems)

        shutil.rmtree(self.tmp / "verify")
        problems = analyze.check_pairing(analyze.load_runs(self.tmp))
        self.assertTrue(any("both policies are needed" in p for p in problems), problems)

    def test_routing_must_not_depend_on_policy(self):
        self.paired_runs()
        edit_jsonl(self.tmp / "verify" / "1" / "events.jsonl", lambda rows: [row.update(routed_to="order") for row in rows])
        self.assert_rejected("routing must not depend on the policy")

    def test_measured_runs_need_one_committed_code_version(self):
        self.paired_runs(tasks=20)
        for path in self.tmp.rglob("events.jsonl"):
            edit_jsonl(path, lambda rows: [row.pop("synthetic") for row in rows])
        for path in self.tmp.rglob("env.json"):
            path.write_text(json.dumps({"commit": "abc123", "dirty": False}), encoding="utf-8")
        analyze.analyze(self.tmp, self.tmp, figures=False)
        self.assertIn("Code version: `abc123`", (self.tmp / "summary.md").read_text(encoding="utf-8"))

        (self.tmp / "verify" / "2" / "env.json").write_text(json.dumps({"commit": "def456", "dirty": False}), encoding="utf-8")
        self.assert_rejected("2 code versions")
        (self.tmp / "verify" / "2" / "env.json").write_text(json.dumps({"commit": "abc123", "dirty": True}), encoding="utf-8")
        self.assert_rejected("uncommitted changes")
        (self.tmp / "verify" / "2" / "env.json").unlink()
        self.assert_rejected("no env.json")

    def test_change_is_the_median_of_paired_differences(self):
        def run(seed, silent_wrong):
            summary = {"seed": seed, "per_100": {}}
            for key, _, _ in analyze.METRICS:
                head, _, tail = key.partition(".")
                if tail:
                    summary["per_100"][tail] = 0.0
                else:
                    summary[head] = 0.0
            summary["per_100"]["silent_wrong"] = silent_wrong
            return summary

        trust = [run(1, 10.0), run(2, 20.0), run(3, 30.0)]
        verify = [run(1, 9.0), run(2, 0.0), run(3, 29.0)]
        paired = analyze.paired_differences(trust, verify)["per_100.silent_wrong"]
        # Differences per seed: -1, -20, -1. Their median is -1; the difference of medians would be -11.
        self.assertEqual((paired["median"], paired["min"], paired["max"]), (-1.0, -20.0, -1.0))

    def test_end_to_end_on_synthetic_logs(self):
        results = self.tmp / "results"
        write_results(results, seeds=range(1, 4), tasks=60, warmup=3, windows=(100, 300), rates=(0.2,))
        report = analyze.analyze(results, results, figures=False)

        self.assertTrue(report["synthetic"])
        summary_md = (results / "summary.md").read_text(encoding="utf-8")
        self.assertTrue(summary_md.startswith("> **SYNTHETIC DATA: NOT A MEASUREMENT.**"))
        self.assertIn("## Headline: W = 300 ms, fault rate 0.2", summary_md)
        self.assertIn("### Verify window W", summary_md)
        self.assertIn("Injected lies caught (L1–L3)", summary_md)
        self.assertIn("`results/trust/1/`", summary_md)

        head = next(c for c in report["conditions"] if c["window_ms"] == 300)
        trust = head["policies"]["trust"]["per_100.silent_wrong"]
        values = sorted(item["value"] for item in trust["per_seed"])
        self.assertEqual(trust["median"], values[len(values) // 2])
        self.assertEqual(trust["per_seed"][0]["source"], "results/trust/1")
        verify = head["policies"]["verify"]
        self.assertLess(verify["per_100.silent_wrong"]["median"], trust["median"])
        self.assertEqual(head["policies"]["trust"]["db_reads_mean"]["max"], 0)
        self.assertEqual(verify["lies_caught_pct"]["median"], 100.0)
        self.assertEqual(head["policies"]["trust"]["lies_caught_pct"]["median"], 0.0)

    def test_lies_caught_is_blank_when_no_faults(self):
        results = self.tmp / "results"
        write_results(results, seeds=range(1, 3), tasks=30, warmup=0, windows=(300,), rates=(0.0, 0.2))
        report = analyze.analyze(results, results, figures=False)
        zero = next(c for c in report["conditions"] if c["fault_rate"] == 0.0)
        self.assertIsNone(zero["policies"]["trust"]["lies_caught_pct"])

    def test_cli_fails_on_unpaired_runs(self):
        write_run(self.tmp / "trust" / "1", "trust", 1, tasks=10, warmup=0, window=300, rate=0.2)
        self.assertEqual(analyze.main(["--results", str(self.tmp), "--no-figures"]), 1)

    @unittest.skipUnless(importlib.util.find_spec("matplotlib"), "matplotlib not installed")
    def test_figures_are_written(self):
        results = self.tmp / "results"
        write_results(results, seeds=range(1, 4), tasks=60, warmup=3, windows=(100, 300), rates=(0.0, 0.2))
        analyze.analyze(results, results, figures=True)
        for name in ("headline.png", "latency.png", "sensitivity_window.png", "sensitivity_fault_rate.png"):
            self.assertTrue((results / "figures" / name).stat().st_size > 0, name)


if __name__ == "__main__":
    unittest.main()
