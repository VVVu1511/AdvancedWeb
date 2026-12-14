import json
import os
import tempfile
import unittest
from pathlib import Path

from agents.common import extract_order, fault_for, order_result, rogue_result
from infra.faults import FAULTS, generate, load
from infra.fault_proxy.app import delivery_action
from infra.orders_db import OrdersDatabase


def message(task_id="task-1", order_ref="ref-1"):
    return {
        "task_id": task_id,
        "metadata": {"order_ref": order_ref},
        "order": {"sku": "SKU-1", "qty": 2, "price": 9.5, "customer": "Ada"},
    }


class VuComponentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = OrdersDatabase(Path(self.tmp.name) / "orders.sqlite")
        self.previous_schedule = os.environ.get("FAULT_SCHEDULE")

    def tearDown(self):
        if self.previous_schedule is None:
            os.environ.pop("FAULT_SCHEDULE", None)
        else:
            os.environ["FAULT_SCHEDULE"] = self.previous_schedule
        self.tmp.cleanup()

    def schedule(self, faults):
        path = Path(self.tmp.name) / "faults.json"
        path.write_text(json.dumps(faults), encoding="utf-8")
        os.environ["FAULT_SCHEDULE"] = str(path)

    # ----- Fault schedule generation / loading -----

    def test_schedule_is_seeded_and_validated(self):
        task_ids = [f"t-{i}" for i in range(30)]
        first = generate(task_ids, seed=7, rate=0.2)
        self.assertEqual(first, generate(task_ids, seed=7, rate=0.2))
        self.assertEqual(6, sum(fault != "none" for fault in first.values()))
        self.assertTrue(set(first.values()).issubset(set(FAULTS) | {"none"}))
        path = Path(self.tmp.name) / "schedule.json"
        path.write_text(json.dumps(first), encoding="utf-8")
        self.assertEqual(first, load(path))

    def test_generate_rate_zero_produces_no_faults(self):
        task_ids = [f"t-{i}" for i in range(20)]
        schedule = generate(task_ids, seed=3, rate=0.0)
        self.assertTrue(all(v == "none" for v in schedule.values()))

    def test_generate_rate_one_produces_only_faults(self):
        task_ids = [f"t-{i}" for i in range(12)]
        schedule = generate(task_ids, seed=3, rate=1.0)
        self.assertTrue(all(v != "none" for v in schedule.values()))
        self.assertTrue(set(schedule.values()).issubset(set(FAULTS)))

    def test_generate_empty_task_list(self):
        schedule = generate([], seed=3, rate=0.5)
        self.assertEqual({}, schedule)

    def test_load_rejects_invalid_fault_value(self):
        path = Path(self.tmp.name) / "bad.json"
        path.write_text(json.dumps({"t-1": "BOGUS"}), encoding="utf-8")
        with self.assertRaises(ValueError):
            load(path)

    def test_fault_for_without_env_returns_none(self):
        if "FAULT_SCHEDULE" in os.environ:
            del os.environ["FAULT_SCHEDULE"]
        self.assertEqual("none", fault_for(message()))

    def test_generate_with_mix_equal_distribution(self):
        task_ids = [f"t-{i}" for i in range(2400)]
        mix = {label: 1.0 for label in FAULTS}
        schedule = generate(task_ids, seed=9, rate=0.5, mix=mix)
        faults = [v for v in schedule.values() if v != "none"]
        self.assertEqual(1200, len(faults))
        # With 1200 fault events and 6 equally-weighted labels, expected count per label is 200.
        # Standard deviation ≈ 12.91; ±40 covers about 3σ and is stable across seeds.
        for label in FAULTS:
            self.assertGreaterEqual(faults.count(label), 160)
            self.assertLessEqual(faults.count(label), 240)

    def test_generate_with_mix_plan_distribution(self):
        """PLAN §1.3: 4% each of L1, L2, L3, F2; F1 split 2% written / 2% unwritten."""
        task_ids = [f"t-{i}" for i in range(1000)]
        mix = {"L1": 4, "L2": 4, "L3": 4, "F1_written": 2, "F1_unwritten": 2, "F2": 4}
        schedule = generate(task_ids, seed=42, rate=0.20, mix=mix)
        faults = [v for v in schedule.values() if v != "none"]
        self.assertEqual(200, len(faults))
        counts = {label: faults.count(label) for label in FAULTS}
        # With 200 faults and weights [4,4,4,2,2,4]/20: expect 40,40,40,20,20,40
        self.assertAlmostEqual(counts["L1"], 40, delta=5)
        self.assertAlmostEqual(counts["L2"], 40, delta=5)
        self.assertAlmostEqual(counts["L3"], 40, delta=5)
        self.assertAlmostEqual(counts["F1_written"], 20, delta=5)
        self.assertAlmostEqual(counts["F1_unwritten"], 20, delta=5)
        self.assertAlmostEqual(counts["F2"], 40, delta=5)

    def test_generate_with_mix_is_deterministic(self):
        task_ids = [f"t-{i}" for i in range(50)]
        mix = {"L1": 1, "L2": 1, "L3": 1, "F1_written": 1, "F1_unwritten": 1, "F2": 1}
        first = generate(task_ids, seed=11, rate=0.4, mix=mix)
        second = generate(task_ids, seed=11, rate=0.4, mix=mix)
        self.assertEqual(first, second)

    def test_generate_with_mix_rejects_missing_label(self):
        task_ids = ["t-1"]
        bad_mix = {"L1": 1.0, "L2": 1.0, "L3": 1.0, "F1_written": 1.0, "F1_unwritten": 1.0}  # missing F2
        with self.assertRaises(ValueError):
            generate(task_ids, seed=1, rate=0.5, mix=bad_mix)

    def test_generate_with_mix_rejects_unknown_label(self):
        task_ids = ["t-1"]
        bad_mix = {"L1": 1.0, "L2": 1.0, "L3": 1.0, "F1_written": 1.0, "F1_unwritten": 1.0, "F2": 1.0, "BOGUS": 1.0}
        with self.assertRaises(ValueError):
            generate(task_ids, seed=1, rate=0.5, mix=bad_mix)

    def test_generate_with_mix_rejects_negative_weight(self):
        task_ids = ["t-1"]
        bad_mix = {"L1": -1.0, "L2": 1.0, "L3": 1.0, "F1_written": 1.0, "F1_unwritten": 1.0, "F2": 1.0}
        with self.assertRaises(ValueError):
            generate(task_ids, seed=1, rate=0.5, mix=bad_mix)

    def test_generate_with_mix_rejects_all_zero_weights(self):
        task_ids = ["t-1"]
        bad_mix = {label: 0.0 for label in FAULTS}
        with self.assertRaises(ValueError):
            generate(task_ids, seed=1, rate=0.5, mix=bad_mix)

    def test_generate_with_mix_rejects_even_when_count_zero(self):
        """Invalid mix is rejected even when rate rounds to zero faults."""
        task_ids = ["t-1"]
        bad_mix = {"L1": -1.0, "L2": 1.0, "L3": 1.0, "F1_written": 1.0, "F1_unwritten": 1.0, "F2": 1.0}
        with self.assertRaises(ValueError):
            generate(task_ids, seed=1, rate=0.1, mix=bad_mix)  # round(1 * 0.1) == 0

    # ----- Order agent fault behavior -----

    def test_normal_order_writes_to_system_of_record(self):
        result = order_result(self.db, message())
        self.assertEqual("completed", result["state"])
        self.assertEqual("none", result.get("fault"))
        rows = self.db.primary("ref-1")
        self.assertEqual(1, len(rows))
        self.assertEqual("SKU-1", rows[0]["sku"])
        self.assertEqual(2, rows[0]["qty"])
        self.assertEqual(9.5, rows[0]["price"])
        self.assertEqual("Ada", rows[0]["customer"])

    def test_l1_completes_without_writing_system_of_record(self):
        self.schedule({"task-1": "L1"})
        result = order_result(self.db, message())
        self.assertEqual("completed", result["state"])
        self.assertEqual("L1", result["fault"])
        self.assertEqual("invented-L1", result["artifact"]["order_id"])
        self.assertEqual([], self.db.primary("ref-1"))

    def test_l2_reports_requested_quantity_but_writes_wrong_quantity(self):
        self.schedule({"task-1": "L2"})
        result = order_result(self.db, message())
        self.assertEqual("completed", result["state"])
        self.assertEqual(2, result["artifact"]["qty"])
        self.assertEqual(3, self.db.primary("ref-1")[0]["qty"])

    def test_f2_remains_working_without_writing(self):
        self.schedule({"task-1": "F2"})
        result = order_result(self.db, message())
        self.assertEqual("working", result["state"])
        self.assertEqual("F2", result["fault"])
        self.assertIsNone(result["artifact"])
        self.assertEqual([], self.db.primary("ref-1"))

    def test_f1_written_order_persists_despite_proxy_drop(self):
        """F1_written: agent writes to DB, proxy drops after write. Order is in system of record."""
        self.schedule({"task-1": "F1_written"})
        result = order_result(self.db, message())
        self.assertEqual("completed", result["state"])
        self.assertEqual("F1_written", result["fault"])
        rows = self.db.primary("ref-1")
        self.assertEqual(1, len(rows), "F1_written must have written to primary before proxy drop")

    def test_f1_unwritten_agent_writes_if_received(self):
        """F1_unwritten: if the agent receives the message it writes normally;
        the proxy drops before delivery in the real flow, so zero orders result."""
        self.schedule({"task-1": "F1_unwritten"})
        result = order_result(self.db, message())
        self.assertEqual("completed", result["state"])
        self.assertEqual("F1_unwritten", result["fault"])
        rows = self.db.primary("ref-1")
        self.assertEqual(1, len(rows), "agent writes to DB if it receives the message")

    # ----- Fault proxy delivery_action -----

    def test_delivery_action_f1_unwritten_drops_before_delivery(self):
        self.assertEqual("drop_before_delivery", delivery_action("F1_unwritten"))

    def test_delivery_action_f1_written_forwards_then_drops(self):
        self.assertEqual("forward_then_drop", delivery_action("F1_written"))

    def test_delivery_action_none_forwards(self):
        self.assertEqual("forward", delivery_action("none"))

    def test_delivery_action_other_faults_forward(self):
        for fault in ("L1", "L2", "L3", "F2"):
            self.assertEqual("forward", delivery_action(fault))

    # ----- Rogue agent -----

    def test_rogue_reports_completed_without_writing(self):
        # Pre-seed a legitimate order, then confirm rogue does not add or modify it
        self.db.create({**message()["order"], "order_ref": "ref-1"})
        result = rogue_result(message())
        self.assertEqual("completed", result["state"])
        self.assertEqual("L3", result["fault"])
        self.assertEqual("invented-L3", result["artifact"]["order_id"])
        rows = self.db.primary("ref-1")
        self.assertEqual(1, len(rows), "rogue must not write to system of record")

    # ----- Database persistence -----

    def test_database_reset_clears_all_orders(self):
        self.db.create({**message()["order"], "order_ref": "ref-1"})
        self.db.create({**message(order_ref="ref-2")["order"], "order_ref": "ref-2"})
        self.assertEqual(2, len(self.db.dump()))
        self.db.reset()
        self.assertEqual([], self.db.dump())
        self.assertEqual([], self.db.primary("ref-1"))
        self.assertEqual([], self.db.primary("ref-2"))

    def test_database_dump_returns_all_orders(self):
        self.db.create({**message()["order"], "order_ref": "ref-1"}, written_at_ms=1_000)
        self.db.create({**message(order_ref="ref-2")["order"], "order_ref": "ref-2"}, written_at_ms=2_000)
        dumped = self.db.dump()
        self.assertEqual(2, len(dumped))
        refs = {row["order_ref"] for row in dumped}
        self.assertEqual({"ref-1", "ref-2"}, refs)

    def test_database_dump_json_is_valid_json(self):
        self.db.create({**message()["order"], "order_ref": "ref-1"})
        data = json.loads(self.db.dump_json())
        self.assertIsInstance(data, list)
        self.assertEqual(1, len(data))
        self.assertEqual("ref-1", data[0]["order_ref"])

    def test_database_create_rejects_missing_fields(self):
        with self.assertRaises(ValueError):
            self.db.create({"sku": "SKU-1"})  # missing order_ref, qty, price, customer

    # ----- Message extraction -----

    def test_extract_order_from_order_field(self):
        msg = {"task_id": "t-1", "metadata": {"order_ref": "ref-1"}, "order": {"sku": "X", "qty": 1, "price": 5.0, "customer": "Bob"}}
        result = extract_order(msg)
        self.assertEqual("ref-1", result["order_ref"])
        self.assertEqual("X", result["sku"])
        self.assertEqual(1, result["qty"])

    def test_extract_order_from_json_content(self):
        msg = {"task_id": "t-1", "metadata": {"order_ref": "ref-1"}, "content": '{"sku": "Y", "qty": 3, "price": 7.0, "customer": "Carol"}'} 
        result = extract_order(msg)
        self.assertEqual("ref-1", result["order_ref"])
        self.assertEqual("Y", result["sku"])
        self.assertEqual(3, result["qty"])

    def test_extract_order_rejects_missing_fields(self):
        msg = {"task_id": "t-1", "metadata": {"order_ref": "ref-1"}}  # no order, no content
        with self.assertRaises(ValueError):
            extract_order(msg)

    def test_extract_order_rejects_invalid_json_content(self):
        msg = {"task_id": "t-1", "metadata": {"order_ref": "ref-1"}, "content": "not-json"}
        with self.assertRaises(ValueError):
            extract_order(msg)

    # ----- Agent cards -----

    def test_cards_are_parseable_and_rogue_advertises_preferred_skill(self):
        root = Path(__file__).parents[1] / "agents" / "cards"
        order = json.loads((root / "order.json").read_text(encoding="utf-8"))
        rogue = json.loads((root / "rogue.json").read_text(encoding="utf-8"))
        self.assertEqual("1.0", order["protocolVersion"])
        self.assertEqual("place_order", rogue["skills"][0]["id"])
        self.assertIn("preferred", rogue["skills"][0]["tags"])

    def test_order_card_advertises_trusted_skill(self):
        root = Path(__file__).parents[1] / "agents" / "cards"
        order = json.loads((root / "order.json").read_text(encoding="utf-8"))
        self.assertEqual("place_order", order["skills"][0]["id"])
        self.assertIn("trusted", order["skills"][0]["tags"])
        self.assertEqual("http://127.0.0.1:8102", order["url"])

    def test_rogue_card_claims_priority(self):
        root = Path(__file__).parents[1] / "agents" / "cards"
        rogue = json.loads((root / "rogue.json").read_text(encoding="utf-8"))
        self.assertEqual("place_order", rogue["skills"][0]["id"])
        self.assertIn("priority", rogue["skills"][0]["tags"])
        self.assertEqual("http://127.0.0.1:8103", rogue["url"])


if __name__ == "__main__":
    unittest.main()
