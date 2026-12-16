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
   `F1_written` and `F1_unwritten` DB persistence, `delivery_action()` for all
   fault labels, weighted `generate(mix=...)` with equal and plan distributions
   and mix validation (missing label, unknown label, negative weight, all-zero
   weights, rejection even when count rounds to zero),
   order card trusted skill, rogue card priority tag.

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

---

# AI usage log — Thái workstream (Nguồn, phân tích & truyền thông)

Tools: a topic-selection assistant (tool name was not recorded) for the question and background facts;
Claude Code (Claude Opus 5.5) for `bench/analyze.py`, `bench/fake_results.py`, `tests/test_analyze.py`,
the CONTRACTS.md draft, `docs/sources.md`, the REPORT.md skeleton and `docs/SLIDES_AND_TALK.md`.

## Changed

1. `bench/analyze.py`: per-run summary (`summarize_run`) and cross-seed median, min–max and IQR,
   written to `results/summary.md`, `results/analysis.json` and `results/figures/*.png`. Every figure
   prints the log folder it came from, so a slide number can be traced to a log (criterion 2).
2. `analyze.py` refuses to report when trust and verify saw different `fault_schedule.json` for a seed,
   when a seed ran under one policy only, or when a stored `summary.json` disagrees with its logs.
3. `bench/fake_results.py`: synthetic logs in the contract format so the analysis could be built
   before `measure.py` exists. Every event carries `synthetic: true` and every output made from it
   carries a "SYNTHETIC: not a measurement" banner, so no fake number can reach REPORT.md or a slide.
4. `docs/sources.md`: 29 facts checked against release notes, PyPI, official docs, the v1.0.1 spec, arXiv and GitHub
   (2026-12-11, re-checked 2026-12-14).
5. `analyze.py` (2026-12-14): it now also rejects logs where the `trust` baseline read the DB, a label contradicts the
   orchestrator's verdict or the DB row count, the two policies sent a different number of payloads to the rogue agent,
   an event's fault differs from the schedule, or runs come from different (or uncommitted) code. It reports the change
   as the median of per-seed paired differences, and the share of injected lies each policy caught.

## Rejected / corrected (the assistant was wrong, and how we caught it)

1. **A2A v1.0 release date.** The topic-selection assistant gave two dates, 12 Mar and 9 Apr 2026.
   The GitHub release notes and the A2A blog date v1.0.0 to 2026-03-12. 9 Apr 2026 is the Linux
   Foundation's one-year press release, not a release (sources.md A1, A7).
2. **"150 production deployments".** The assistant turned "more than 150 organizations supporting the
   standard" into 150 production deployments. The press release counts supporters (sources.md A7).
3. **Question v2 (cross-checking two agents) dropped.** It cannot work for tasks with side effects: asking
   a second agent to repeat an order places a second order.
4. **"75.8% false success" without its scope.** The plan quoted 75.8% bare. The arXiv abstract limits it to
   AppWorld self-assessing coding-agent trajectories with explicit status claims; the same paper reports 3%
   and 45–48% elsewhere. REPORT and slides must quote the scope (sources.md P1).
5. **Ambiguous `a2a-rs` reference.** The plan cites "a2a-rs #431" with no owner. Two popular repos have that name;
   `EmilLindfors/a2a-rs` has no issue #431. The cited issue is `a2aproject/a2a-rs#431` (sources.md G4).
6. **Prediction that does not match the label definitions.** Running `analyze.py` on synthetic logs showed that
   PLAN §1.4 counts a re-sent `F1_written` order as `silent_wrong` as well as `duplicate`, while PLAN §1.7
   predicts them separately. Raised with the team before the runs (docs/THAI_HANDOFF.md, open question 1).
7. **"Closed" read as "fixed" (Claude Code's own error).** The first `docs/sources.md` and this log said the cited
   a2a-python#1175 and kagent#2447 were "since closed", implying fixed. A self-review re-read both timelines: a stale
   bot closed them as *not planned*, with no fix. Corrected in sources.md G1/G2 and in how REPORT may cite them.
8. **v0.3 method names in our own contract (Claude Code's own error).** The CONTRACTS.md draft counted
   `message/send` / `message/stream` calls. Checking the v1.0.1 specification showed v1.0 uses `SendMessage` /
   `SendStreamingMessage` (sources.md A9). Corrected before Linh codes against it.
9. **A synthetic number in the slide template (Claude Code's own error).** `docs/SLIDES_AND_TALK.md` used
   "14 → 0" from the synthetic run as a formatting example, breaking our own rule. Replaced by placeholders.
10. **Rejected:** using the synthetic numbers anywhere in REPORT.md, the slides or the Facebook post. They only
   test the pipeline.
11. **A recommendation without its tail cost.** The REPORT §6 draft said W = 1000 ms "nearly removed" the false
   alarms. Reading `results/analysis.json` by W showed verify's p95 rising from 310 ms to 1010 ms, because a
   task with no stored order waits the full W. Added to REPORT §6, slide 10 and the talk.
12. **A talk script written before the results (Claude Code's own error).** The H8 script in
   `docs/SLIDES_AND_TALK.md` had Vũ say the agents run on ADK, LangGraph and CrewAI through `a2a-sdk`, and had
   Thái predict "≈ 12". Compared with README and the freeze-v1 contract, the replay build installs none of those
   frameworks and the committed prediction is ≈ 14. The script now lives only in `TALK.md`.
# Linh — orchestrator and measurement

## Entry: rejected a plausible but invalid “official” development run

- **Tool/use:** Coding assistant implemented the deterministic router,
  trust/verify orchestration, measurement runner and classifier.
- **Applied:** Contract fields, paired schedules, primary-DB classification,
  dirty-tree protection, synthetic development mode and analyzer validation.
- **Checked/rejected:** The first end-to-end run produced realistic headline
  numbers, but it came from uncommitted code. I rejected those numbers for the
  report and required `--development` to stamp every event `synthetic: true`.
  The existing analyzer then displayed its “NOT A MEASUREMENT” banner. Official
  results must be regenerated from one clean commit after contract approval.

