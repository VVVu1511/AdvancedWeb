Repository: https://github.com/VVVu1511/AdvancedWeb/tree/seminar/seminar

# Trust the A2A task state, or verify the outcome?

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
With the contract fixed before `freeze-v1`, the expected trust result is about
14 silent wrong orders per 100 tasks: 12 from L1–L3 plus about 2 successful
`F1_written` duplicates, which also count in the overlapping duplicate metric.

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

The replay seam does not negotiate an A2A wire version. Each `env.json` records
the Python version, locked packages, OS, CPU identifier, command, commit and
`freeze-v1` tag. `bench/analyze` verified that paired policies used identical
fault schedules and that all 70 runs came from commit `c00b402` with a clean
experiment tree.

## 3. Baseline vs change, and what was held fixed (Vũ, ≤ 100 words + table)

The intended baseline accepts an A2A completion artifact. The intended change
reads the system of record by `order_ref` and compares SKU, quantity, price,
and customer before accepting success. All other factors must remain fixed:
machine and process layout; task set and seed; agent cards and deterministic
router; retry and timeout configuration; task metadata; fault schedule; read
lag distribution; and recorded LLM responses. Both policies must use the same
saved schedule per seed. The analyzer enforced these controls across all
headline and sensitivity runs.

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

At W = 300 ms and a 20% fault rate, `verify` caught 100% of injected L1–L3
lies across every seed, compared with 0% for `trust`. Silent wrong orders fell
from a median 13.5 per 100 tasks [12–16] to 0 [0–0]. The paired reduction was
13.5 per 100 [12–16], close to the preregistered expectation of about 14.
`verify` converted L1, L2 and L3 into reported failures and prevented every
`F1_written` duplicate. Payloads still reached the rogue agent equally often.

| Metric, median [min–max] | trust | verify | Paired change |
|---|---:|---:|---:|
| Silent wrong /100 | 13.5 [12–16] | 0 [0–0] | -13.5 [-16 to -12] |
| Duplicates /100 | 2 [1.5–4.5] | 0 [0–0] | -2 [-4.5 to -1.5] |
| False alarms /100 | 0 [0–0] | 5 [3.5–7] | +5 [3.5–7] |
| Latency p50, ms | 8 [8–8] | 107 [99–109] | +99 [91–101] |
| Latency p95, ms | 16 [16–16] | 310 [310–310] | +294 [294–294] |
| DB reads/task | 0 | 1 | +1 |

The cost was one database read per task, 99 ms higher median latency, and five
false alarms per 100 tasks. False alarms came from clean or persisted orders
whose simulated replica lag exceeded W. The sensitivity sweep confirms the
trade-off: false alarms fell from 88.5/100 at W = 0 to 31 at 100 ms, 5 at
300 ms and 0 at 1000 ms, while verify kept silent wrong orders at zero.
Increasing the fault rate from 0% to 30% raised trust's silent wrong median
from 0 to 20.5/100; verify remained at zero (`results/summary.md`).

![Headline results](results/figures/headline.png)

## 6. Recommendation and when not to use it (Thái, ≤ 200 words)

Verify against the system of record when a remote completion triggers an
expensive or hard-to-reverse side effect such as an order, payment or resource
provisioning. Choose W from the observed replica-lag distribution. In this
simulation, W = 300 ms removed all silent wrong outcomes while adding a median
five false alarms per 100 tasks. W = 1000 ms removed those false alarms
(median 0 [0–0.5]) but raised verify's p95 latency from 310 ms to 1010 ms,
because a task with no stored order waits the full W; p50 stayed at 107 ms
(`results/analysis.json`, `latency_p95` by W).

Do not use this pattern when the orchestrator cannot read a trustworthy system
of record, when no queryable record exists, or when the latency budget cannot
cover replica lag. It also adds a read credential and schema coupling that may
cost more than an occasional retry for cheap, idempotent work. The verification
branch itself is nine executable lines, but operating the read path is the real
cost.

Verification does not prevent disclosure to a rogue agent. Both policies sent
the same number of payloads to the rogue route. Signed Agent Cards and card
validation address that separate risk [S-A4, S-P4].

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

Thái:
- Faults are independent per task with fixed weights (rate swept 0–30%). Real
  failures cluster, which would widen trust's spread across runs.
- Replica lag is simulated (p95 300 ms). A real replica with a longer tail
  raises false alarms at the same `W`.
- Latencies are local (trust p50 8 ms): only the added read and wait transfer
  to a real network, not the absolute numbers.
- An LLM router, unlike ours, may pick the rogue agent more or less often
  [S-P4]: the L3 share changes, not whether verify catches it.
- We count leaked payloads but not their harm.

## 8. Sources (Thái)

Read on 2026-12-11; S-A9 and the issue states in S-G1..G4 were read on 2026-12-14.
Full table with quotes: `docs/sources.md`.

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
