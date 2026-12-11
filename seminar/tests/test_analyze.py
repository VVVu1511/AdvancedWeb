import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from bench import analyze
from bench.fake_results import write_results, write_run


def event(task_id, latency, *, warmup=False, policy="trust", seed=1, **extra):
    return {
        "run": f"{policy}-s{seed}", "seed": seed, "policy": policy, "task_id": task_id, "fault": "none",
        "warmup": warmup, "latency_ms": latency, "a2a_calls": 1, "db_reads": 0,
        "window_ms": 300, "fault_rate": 0.2, **extra,
    }


def write_jsonl(path, rows):
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")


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
            event("t-1", 20.0, routed_to="rogue"),
            event("t-2", 30.0),
            event("t-3", 40.0),
        ])
        write_jsonl(run / "classified.jsonl", [
            {"task_id": "t-0", "fault": "none", "label": "correct", "duplicate": False},
            {"task_id": "t-1", "fault": "L3", "label": "silent_wrong", "duplicate": False},
            {"task_id": "t-2", "fault": "F1_written", "label": "silent_wrong", "duplicate": True},
            {"task_id": "t-3", "fault": "none", "label": "correct", "duplicate": False},
        ])
        (run / "fault_schedule.json").write_text('{"t-1": "L3", "t-2": "F1_written"}', encoding="utf-8")
        return run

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
        self.assertFalse(summary["synthetic"])

    def test_missing_label_is_an_error(self):
        run = self.hand_run()
        write_jsonl(run / "classified.jsonl", [{"task_id": "t-0", "label": "correct"}])
        with self.assertRaisesRegex(analyze.AnalysisError, "no label"):
            analyze.summarize_run(run)

    def test_unknown_label_is_an_error(self):
        run = self.hand_run()
        rows = [{"task_id": f"t-{i}", "label": "correct"} for i in range(4)]
        rows[0]["label"] = "ok"
        write_jsonl(run / "classified.jsonl", rows)
        with self.assertRaisesRegex(analyze.AnalysisError, "unknown label"):
            analyze.summarize_run(run)

    def test_stored_summary_must_match_logs(self):
        run = self.hand_run()
        stored = analyze.write_run_summary(run)
        self.assertEqual(len(analyze.load_runs(self.tmp)), 1)
        stored["counts"]["silent_wrong"] = 0
        (run / "summary.json").write_text(json.dumps(stored), encoding="utf-8")
        with self.assertRaisesRegex(analyze.AnalysisError, "disagrees with its logs"):
            analyze.load_runs(self.tmp)

    def test_spread_reports_median_range_and_iqr(self):
        stats = analyze.spread([12.0, 10.0, 14.0, 11.0, 13.0])
        self.assertEqual((stats["median"], stats["min"], stats["max"]), (12.0, 10.0, 14.0))
        self.assertEqual((stats["q1"], stats["q3"]), (11.0, 13.0))

    def test_pairing_rejects_different_schedules_and_missing_policy(self):
        for policy in ("trust", "verify"):
            write_run(self.tmp / policy / "1", policy, 1, tasks=30, warmup=2, window=300, rate=0.2)
        self.assertEqual(analyze.check_pairing(analyze.load_runs(self.tmp)), [])

        (self.tmp / "verify" / "1" / "fault_schedule.json").write_text("{}", encoding="utf-8")
        problems = analyze.check_pairing(analyze.load_runs(self.tmp))
        self.assertTrue(any("different fault schedules" in p for p in problems), problems)

        shutil.rmtree(self.tmp / "verify")
        problems = analyze.check_pairing(analyze.load_runs(self.tmp))
        self.assertTrue(any("both policies are needed" in p for p in problems), problems)

    def test_end_to_end_on_synthetic_logs(self):
        results = self.tmp / "results"
        write_results(results, seeds=range(1, 4), tasks=60, warmup=3, windows=(100, 300), rates=(0.2,))
        report = analyze.analyze(results, results, figures=False)

        self.assertTrue(report["synthetic"])
        summary_md = (results / "summary.md").read_text(encoding="utf-8")
        self.assertTrue(summary_md.startswith("> **SYNTHETIC DATA: NOT A MEASUREMENT.**"))
        self.assertIn("## Headline: W = 300 ms, fault rate 0.2", summary_md)
        self.assertIn("### Verify window W", summary_md)
        self.assertIn("`results/trust/1/`", summary_md)

        head = next(c for c in report["conditions"] if c["window_ms"] == 300)
        trust = head["policies"]["trust"]["per_100.silent_wrong"]
        values = sorted(item["value"] for item in trust["per_seed"])
        self.assertEqual(trust["median"], values[len(values) // 2])
        self.assertEqual(trust["per_seed"][0]["source"], "results/trust/1")
        verify = head["policies"]["verify"]
        self.assertLess(verify["per_100.silent_wrong"]["median"], trust["median"])
        self.assertEqual(head["policies"]["trust"]["db_reads_mean"]["max"], 0)

    def test_cli_fails_on_unpaired_runs(self):
        write_run(self.tmp / "trust" / "1", "trust", 1, tasks=10, warmup=0, window=300, rate=0.2)
        self.assertEqual(analyze.main(["--results", str(self.tmp), "--no-figures"]), 1)

    @unittest.skipUnless(importlib.util.find_spec("matplotlib"), "matplotlib not installed")
    def test_figures_are_written(self):
        results = self.tmp / "results"
        write_results(results, seeds=range(1, 4), tasks=60, warmup=3)
        analyze.analyze(results, results, figures=True)
        self.assertTrue((results / "figures" / "headline.png").stat().st_size > 0)
        self.assertTrue((results / "figures" / "latency.png").stat().st_size > 0)


if __name__ == "__main__":
    unittest.main()
