Repository: https://github.com/VVVu1511/AdvancedWeb/tree/seminar/seminar

# Trust the A2A task state, or verify the outcome?

<!--
H8 SKELETON (Thái). Section owners and word budgets keep the report within 3 pages.
Rules:
  - Every number comes from results/summary.md (python -m bench.analyze). Cite the
    table or file next to it. No number from a run marked SYNTHETIC.
  - Every fact about a tool, version, date or paper comes from docs/sources.md and
    cites its row there; the Sources section lists the URL and the date read.
  - Replace each TODO, then delete this comment.
Budget (words, tables excluded): Question 120 · Setup + Held fixed 250 (Vũ) ·
Method 150 (Linh) · Findings 300 · Recommendation + When not 200 · Limits 200
(Linh 100 technical + Thái 100) · Sources: list only.
-->

## 1. Question (Thái, ≤ 120 words)

When a remote A2A agent built with another framework reports `completed` for
work it did not do (a false success, a rogue agent behind a poisoned Agent
Card, or a task whose stream dropped), does verifying each outcome against
the system of record, instead of trusting the A2A task state, cut **wrong
orders per 100 tasks**, and how much **median latency (ms)** and how many
**false alarms per 100 tasks** does it add?

Why it matters: A2A v1.0, the first release its authors call stable, shipped
on 2026-03-12 [S-A1, S-A2], and agents that claim success without doing the
work are a measured failure mode, not a hypothetical one [S-P1, S-P5].

**Prediction, committed before the runs** (the git history of this file is
the proof; PLAN.md §1.7): `trust` reports success for every injected lie
(L1–L3, 0% caught), so silent wrong orders ≈ the lie rate; `verify` catches
them (≈ 100%), gives ≈ 0 silent wrong orders and fewer duplicates, raises
false alarms when the wait window `W` is shorter than the replica lag, and
adds about one DB read plus the lag wait to latency.
TODO(team, before `freeze-v1`): put the numbers back in once two open
decisions are made (docs/THAI_HANDOFF.md 1 and 4): whether a re-sent
`F1_written` order counts as `silent_wrong` as well as `duplicate`, and the
real fault mix (4% per fault type as PLAN says, or 3.3% per label as the code does).

## 2. Setup (Vũ, ≤ 150 words)

The experiment is designed around a SQLite primary orders database and a
separate read API that can delay visibility of committed orders. The honest
order service receives a task containing an orchestrator-provided `order_ref`,
replays structured order fields, writes the primary record, and returns an
artifact. A rogue service instead returns a fabricated completion artifact.
The fault schedule is generated from the run seed and stored with the run so
that paired trust and verify runs receive identical task-level faults.

**Verified replay infrastructure:** `uv.lock` pins FastAPI 0.127.1, HTTPX
0.28.1, Uvicorn 0.40.0 and Matplotlib 3.10.8 under Python 3.12–3.13. It does
not install `a2a-sdk`, Google ADK, LangGraph or CrewAI; versions listed in
`docs/sources.md` are researched latest releases, not experiment dependencies.
Agent Cards use the A2A v1.0 shape (`supportedInterfaces` with URL, JSON-RPC
binding and protocolVersion 1.0) per `docs/sources.md` A11. The replay runner
simulates seeded log-normal replica lag (median 80 ms, p95 300 ms).

At the time of this draft, the A2A wire version actually negotiated has not
been measured (no SDK integration). Exact package versions, protocol wire
version, hardware details, and load therefore must be added after the integrated
implementation is installed and measured. The `fault_schedule.json` pairing
rule (byte-identical per seed between trust and verify) is enforced by
`bench/analyze.py`. Draft: docs/VU_REPORT_SECTIONS.md.

## 3. Baseline vs change, and what was held fixed (Vũ, ≤ 100 words + table)

The intended baseline accepts an A2A completion artifact. The intended change
reads the system of record by `order_ref` and compares SKU, quantity, price,
and customer before accepting success. All other factors must remain fixed:
machine and process layout; task set and seed; agent cards and deterministic
router; retry and timeout configuration; task metadata; fault schedule; read
lag distribution; and recorded LLM responses. Both policies must use the same
saved schedule per seed. This draft does not claim that these controls have
been enforced in a run; the missing orchestrator and results are blockers.

**Verified fault model**: L1 (completed without DB write), L2 (wrong qty, correct
artifact), L3 (rogue, no DB write), F1_written (order persists despite proxy
drop), F1_unwritten (proxy drops before delivery, zero orders), F2 (working,
no DB write). Pairing check in `bench/analyze.py` ensures trust and verify
schedules are byte-identical per seed.

## 4. Method and how to re-run (Linh, ≤ 150 words)

From a clean commit, `uv run measure --runs 5 --tasks 200 --window 300
--fault-rate 0.2 --sensitivity` runs five paired seeds under `trust` and
`verify`. Both policies receive the same deterministic tasks, Agent Cards,
fault schedule and retry settings. Every run starts with a fresh SQLite
database and ten uncounted warm-up tasks. Replay mode is the default, so no
model key or changing model response enters the comparison. The classifier
joins each event to the final primary-database dump by `order_ref`: success is
correct only when exactly one stored order matches SKU, quantity, price and
customer; otherwise it is silently wrong. Failures with a matching order are
false alarms; other failures are loud. Raw events, schedules, database dumps,
labels, summaries and environment metadata are stored below `results/`.
`uv run analyze --results results --out results` validates and aggregates them.
Fresh-clone steps and the file layout are in README.md.

## 5. Findings (Thái, ≤ 300 words + 1 table + 1 figure)

TODO(Thái, after H6): paste the headline table from `results/summary.md`
(median [min–max] over 5 seeds, W = 300 ms, fault rate 0.2) with these rows
only: silent wrong /100, duplicates /100, false alarms /100, latency p50 and
p95 (ms), A2A calls and DB reads per task. Figure: `results/figures/headline.png`.

Write, in this order:
1. **What changed and by how much**: the share of injected lies caught
   (`lies_caught_pct`) and silent wrong orders/100, trust → verify. Quote the
   "Change" column: it is the per-seed paired difference with its own min–max.
2. **Say why trust has no spread** on silent wrong orders if that is what the
   logs show: the schedule injects a fixed number of faults per seed, so trust's
   count follows the injection. The measured part is what verify catches, what
   it costs and how that moves with `W`. Say it before the red team does.
3. **Which faults it caught**: from the "Outcome by injected fault" table
   (expected: L1, L2, L3 become reported failures; F1_written duplicates disappear).
4. **What it costs**: latency p50/p95 difference in ms, DB reads per task,
   false alarms /100; explain false alarms by `verify_wait_ms` vs replica lag.
5. **Against the prediction** in §1: say where it held and where it did not.
6. **Sensitivity** (one sentence each): false alarms and latency as W goes
   0 → 1000 ms; silent wrong orders as fault rate goes 0 → 30%
   (`results/figures/sensitivity_*.png`).

## 6. Recommendation and when not to use it (Thái, ≤ 200 words)

TODO(Thái, after H6). Shape:
- **Recommendation**: verify against the system of record whenever a remote
  agent's `completed` triggers a side effect you cannot undo cheaply (orders,
  payments, provisioning); choose `W` from the measured replica lag (the W
  sweep gives the trade-off in numbers).
- **When not to use it**:
  - **You cannot read the other side's system of record.** A2A exists for
    agents across team and company boundaries; there the orchestrator usually
    has no read access to the remote team's database. Our setup assumes it
    does. Without that access (or a trusted read API from the other side),
    verify is not available at all, and this is the first thing to check.
  - There is no system of record to read (pure-text answers, third-party side
    effects you cannot query): verification has nothing to compare.
  - The read path itself is untrusted or served by the same agent.
  - Latency budgets tighter than the replica lag: you trade silent errors for
    false alarms (cite the W = 0 / 100 ms rows).
  - Read-only or idempotent tasks where a wrong answer is cheap to retry.
- **Costs beyond milliseconds**: a read credential for the orchestrator (a new
  attack surface and a coupling to the other team's schema), a field-by-field
  comparison to maintain when the order format changes, and the code branch
  itself (the verify branch is nine executable lines in
  `orchestrator/core.py::_evaluate`).
- **What verify does not fix**: the payload still reaches the rogue agent
  (`payload_to_rogue` is the same under both policies), so data leakage needs
  Agent Card checks (signed cards [S-A4], card validation [S-P4]), not verification.

## 7. Limits of this measurement (Linh 100 words technical + Thái 100 words)

Linh (technical): The default experiment runs replay-mode Python service seams
on one machine, not independent network hosts, and therefore excludes real WAN
jitter, process contention and framework interoperability failures. Replica lag
is a deterministic log-normal simulation rather than a real database replica.
Recorded structured orders replace live LLM extraction, controlling model
variation but excluding model latency and nondeterminism. Agent Cards declare
A2A v1.0, but the current implementation does not negotiate the protocol with
`a2a-sdk`; no cross-framework claim is valid until the disabled `--live` path is
implemented and tested.

Thái (draft):
- Faults are injected at a fixed 20% and are independent per task. Real
  failures cluster (an agent that lies once may lie often; outages hit many
  tasks at once), which would change both the error rate and the cost of `W`.
- The replica lag is simulated from a fixed distribution; a real replica with
  a longer tail raises false alarms for the same `W`.
- Our router is deterministic; an LLM router may pick the rogue agent more or
  less often [S-P4], which changes the L3 share but not whether verify catches it.
- We count leaked payloads but do not measure their harm.

## 8. Sources (Thái)

All read on 2026-12-11. Full table with quotes: `docs/sources.md`.

- [S-A1] A2A v1.0.0 release notes. https://github.com/a2aproject/A2A/releases/tag/v1.0.0
- [S-A2] A2A blog, "A2A Protocol Ships v1.0", 2026-03-12. https://github.com/a2aproject/A2A/blob/main/docs/blog/posts/announcing-1.0.md
- [S-A4] Same post, Signed Agent Cards.
- [S-A9] A2A specification v1.0.1 (method names, task states, Agent Card `supportedInterfaces`). https://github.com/a2aproject/A2A/blob/v1.0.1/docs/specification.md
- [S-A7] Linux Foundation press release, 2026-04-09. https://www.linuxfoundation.org/press/a2a-protocol-surpasses-150-organizations-lands-in-major-cloud-platforms-and-sees-enterprise-production-use-in-first-year
- [S-F*] PyPI: a2a-sdk, google-adk, langgraph, crewai (researched versions only;
  these frameworks are not installed in replay mode). https://pypi.org/project/a2a-sdk/
- [S-S2] OWASP Top 10 for Agentic Applications, 2025-12-09 (ASI07, ASI08, ASI10). https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/
- [S-P1] Advani, False success in LLM agents, arXiv:2606.09863. https://arxiv.org/abs/2606.09863
- [S-P3] Lotfi et al., A2ABreak, arXiv:2609.10871. https://arxiv.org/abs/2609.10871
- [S-P4] Guirao Aguilera et al., Securing Agent Cards, arXiv:2611.18887. https://arxiv.org/abs/2611.18887
- [S-P5] Cemri et al., MAST, arXiv:2503.13657. https://arxiv.org/abs/2503.13657
- [S-G1..G4] a2a-python#1175 and kagent#2447 (closed as stale, never fixed), A2A#1986 (open), a2a-rs#431 (fixed). Links in docs/sources.md §5.
