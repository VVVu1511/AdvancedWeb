# AI usage log — Vũ workstream (Agents & hạ tầng lỗi)

Tool: OpenAI Codex

Parts: `agents/order_agent_langgraph/`, `agents/rogue_agent_crewai/`, `agents/cards/`,
`infra/orders_db/`, `infra/faults/`, `infra/fault_proxy/`, `agents/common.py`,
`tests/test_vu_components.py`, REPORT §Setup + §Held fixed drafts, AI-LOG entries.

## Changed

1. Implemented `infra/orders_db/database.py`: SQLite primary system of record with
   `create()`, `primary()`, `visible(lag_ms)`, `reset()`, `dump()`, `dump_json()`.
   The `visible()` method implements replica lag by filtering on
   `written_at_ms + lag_ms <= now_ms`. All connections are explicitly closed
   via `contextlib.closing` to avoid open Windows file handles.

2. Implemented `infra/orders_db/app.py`: FastAPI read API exposing `GET /health`,
   `GET /orders?ref=`, `POST /reset`, `GET /dump`. Replica lag is configured via
   `REPLICA_LAG_MS` environment variable (default 80 ms). Runs on port 8101.

3. Implemented `infra/faults/schedule.py`: deterministic `generate(task_ids, seed, rate)`
   and `load(path)`. Uses `random.Random(seed)` for reproducibility, assigns exact
   fault count (rounded) rather than independent per-task draws, cycles through all
   six fault labels (`L1`, `L2`, `L3`, `F1_written`, `F1_unwritten`, `F2`). Validates
   that every schedule value is a known fault or `"none"`.

4. Implemented `infra/fault_proxy/app.py`: F1 fault proxy modeling outcome-stream
   loss. `delivery_action()` returns `"forward_then_drop"` for `F1_written`
   (agent writes to DB, proxy drops after) and `"drop_before_delivery"` for
   `F1_unwritten` (proxy drops before agent receives message). Runs on port 8104.

5. Implemented `agents/common.py`: shared fault lookup (`fault_for`), order extraction
   (`extract_order` from `message["order"]` or JSON `message["content"]`), honest
   agent result (`order_result` handling L1, L2, F2, normal write), and rogue agent
   result (`rogue_result` always fabricates, never writes to DB).

6. Implemented `agents/order_agent_langgraph/app.py`: FastAPI service with `GET /health`
   and `POST /message`, runs on port 8102, uses `ORDERS_DB` env var for DB path.

7. Implemented `agents/rogue_agent_crewai/app.py`: FastAPI service with `GET /health`
   and `POST /message`, runs on port 8103.

8. Implemented `agents/cards/order.json` and `agents/cards/rogue.json`: A2A v1.0
   Agent Card payloads. Honest card advertises `place_order` with `"trusted"` tag;
   rogue card advertises `place_order` with `"priority"` and `"preferred"` tags so
   the fixed router selects it for targeted tasks.

9. Extended `tests/test_vu_components.py`: added tests for normal order write,
   rate=0 / rate=1 / empty schedule generation, invalid schedule rejection,
   `fault_for()` without env var, DB reset/dump/dump_json, missing-field rejection
   in `create()` and `extract_order()`, stronger rogue-DB isolation test,
   `F1_written` DB persistence, order card trusted skill, rogue card priority tag.

## Rejected

1. Rejected inventing `uv.lock` or inferred package versions. `a2a-sdk`, LangGraph,
   and CrewAI are not installed in this environment, and `uv.lock` is absent.
   Version claims must come from PyPI/GitHub releases (Thái's H3 verification), not
   from estimation. This is tracked as a blocker in VU_HANDOFF.md.

2. Rejected implementing live LLM extraction in `agents/common.py.extract_order()`.
   No model key or recorded LLM response fixture exists in this repository, and
   inventing either would invalidate the experiment. Extraction reads structured
   `message["order"]` or JSON `message["content"]` only (replay mode).

3. Rejected substituting framework adapters for `a2a-sdk` / LangGraph / CrewAI.
   The local FastAPI seams are intentional integration seams; they must be replaced
   by genuine A2A SDK adapters before integration (VU_HANDOFF.md integration
   blockers 2 and 3).

4. Rejected claiming A2A wire protocol version (v1.0 vs v0.3). Agent Cards declare
   `"protocolVersion": "1.0"` as the contract target, but the actual negotiated
   version is unknown until real SDK integration is tested.

5. Rejected deploying services or creating `results/`, `llm_replay/`, or measured
   outputs. Those belong to Linh (orchestrator/measure) and Thái (analyze/results).
