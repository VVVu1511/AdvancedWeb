import json
import tempfile
import unittest
from pathlib import Path

from bench.classify import classify_run
from bench.measure import run_one
from infra.orders_db import OrdersDatabase
from orchestrator import Orchestrator, Router, RunConfig


ROOT = Path(__file__).parents[1]
CARDS = (ROOT / "agents/cards/order.json", ROOT / "agents/cards/rogue.json")
ORDER = {"sku": "SKU-1", "qty": 2, "price": 9.5, "customer": "Ada"}


class LinhOrchestratorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = OrdersDatabase(Path(self.tmp.name) / "orders.sqlite")
        self.router = Router(CARDS)

    def tearDown(self):
        self.tmp.cleanup()

    def orchestrator(self, policy, window=300):
        return Orchestrator(self.router, self.db, RunConfig(policy, seed=7, window_ms=window))

    def test_router_is_deterministic_and_policy_independent(self):
        self.assertEqual("order", self.router.route("place_order").name)
        self.assertEqual("rogue", self.router.route("place_order", targeted=True).name)
        self.assertEqual("1.0", self.router.route("place_order").protocol_version)

    def test_trust_accepts_lie_and_verify_rejects_it(self):
        trust = self.orchestrator("trust").execute("t-l1", ORDER, "L1")
        self.assertEqual("success", trust.verdict)
        self.assertEqual(0, trust.db_reads)

        verify = self.orchestrator("verify").execute("t-l1-v", ORDER, "L1")
        self.assertEqual("failure", verify.verdict)
        self.assertEqual(1, verify.db_reads)

    def test_verify_prevents_f1_written_duplicate(self):
        trust = self.orchestrator("trust").execute("t-f1", ORDER, "F1_written")
        trust_ref = Orchestrator.order_ref(7, "t-f1")
        self.assertEqual(2, len(self.db.primary(trust_ref)))
        self.assertEqual(1, trust.retries)

        verify = self.orchestrator("verify", window=1000).execute("t-f1-v", ORDER, "F1_written")
        verify_ref = Orchestrator.order_ref(7, "t-f1-v")
        self.assertEqual(1, len(self.db.primary(verify_ref)))
        self.assertEqual(0, verify.retries)

    def test_short_window_can_create_false_alarm(self):
        result = self.orchestrator("verify", window=0).execute("clean", ORDER, "none")
        self.assertEqual("failure", result.verdict)
        self.assertEqual(1, len(self.db.primary(Orchestrator.order_ref(7, "clean"))))


class LinhPipelineTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_run_one_writes_the_complete_contract(self):
        run_dir = self.root / "trust" / "1"
        summary = run_one(
            run_dir, policy="trust", seed=1, tasks=20, warmup=2,
            window_ms=300, fault_rate=0.2, commit="test-commit", dirty=True,
            command="test", development=True,
        )
        for name in (
            "events.jsonl", "fault_schedule.json", "db_dump.json",
            "classified.jsonl", "summary.json", "env.json",
        ):
            self.assertTrue((run_dir / name).is_file(), name)
        events = [json.loads(line) for line in (run_dir / "events.jsonl").read_text().splitlines()]
        self.assertEqual(22, len(events))
        self.assertEqual(2, sum(event["warmup"] for event in events))
        self.assertTrue(all(event["synthetic"] for event in events))
        self.assertEqual(20, summary["tasks"])
        self.assertEqual(0, summary["db_reads_mean"])

    def test_classifier_uses_database_ground_truth(self):
        run_dir = self.root / "run"
        run_dir.mkdir()
        event = {
            "task_id": "t-1", "order_ref": "ref-1", "requested_order": ORDER,
            "fault": "L2", "warmup": False, "orchestrator_verdict": "success",
        }
        (run_dir / "events.jsonl").write_text(json.dumps(event) + "\n")
        wrong = {**ORDER, "id": 1, "order_ref": "ref-1", "qty": 3, "written_at_ms": 1}
        (run_dir / "db_dump.json").write_text(json.dumps([wrong]))
        # Stub the analyzer inputs after classification; only inspect the row here.
        original = classify_run.__globals__["write_run_summary"]
        classify_run.__globals__["write_run_summary"] = lambda _: {}
        try:
            rows = classify_run(run_dir)
        finally:
            classify_run.__globals__["write_run_summary"] = original
        self.assertEqual("silent_wrong", rows[0]["label"])
        self.assertEqual(1, rows[0]["db_orders"])


if __name__ == "__main__":
    unittest.main()
