# Sources and facts (owner: Thái)

Every fact about a tool, protocol, paper or issue that REPORT.md, the slides
or the talk states must have a row here: the official source, the date we
read it, and a short quote. REPORT §Sources is built from this file.

- **Read on:** 2026-12-11 for every row unless marked otherwise. Rows A9–A11 and the
  issue states in §5 were read on 2026-12-14.
- **Status:** ✅ checked against the official source · ⚠️ checked, with a
  caveat on how we may phrase it · ❓ not yet checked: do not use.
- Package versions below are "latest on PyPI on the read date". The versions
  we actually ran come from `uv.lock` (H3) and replace these in REPORT §Setup.

## 1. The A2A protocol

| # | Fact | Source | Quote / evidence | Status |
|---|---|---|---|---|
| A1 | A2A **v1.0.0** was released on **2026-03-12**. | GitHub release `v1.0.0`, https://github.com/a2aproject/A2A/releases/tag/v1.0.0 | Release notes header: "1.0.0 … (2026-03-12)"; published 2026-03-12T16:34Z | ✅ |
| A2 | v1.0 is described by the project as "the first stable, production-ready version". | A2A blog, 2026-03-12, https://github.com/a2aproject/A2A/blob/main/docs/blog/posts/announcing-1.0.md | "marking the first stable, production-ready version of the open standard" | ✅ |
| A3 | v1.0 has breaking changes; an Agent Card can advertise v0.3 and v1.0 at once. | same as A2 | "includes breaking changes in the interaction protocol"; AgentCard "allows agents to advertise support for both existing v0.3 protocol behavior and v1.0" | ✅ |
| A4 | v1.0 introduces **Signed Agent Cards**. | same as A2 | "Signed Agent Cards provide cryptographic verification of agent identity and metadata" | ✅ |
| A5 | **v1.0.1** is the latest spec release. | GitHub release `v1.0.1`, https://github.com/a2aproject/A2A/releases/tag/v1.0.1 | Release notes say "(2026-05-26)"; GitHub published the release 2026-05-28. **Cite as "v1.0.1 (May 2026)"**, not a single day. | ⚠️ |
| A6 | v1.0.1 fixed TaskStatus values in the spec. | same as A5 | "TaskStatus values in the specification (#1801)" | ✅ |
| A7 | More than **150 organizations support** A2A (Linux Foundation, one-year mark). | Linux Foundation press release, 2026-04-09, https://www.linuxfoundation.org/press/a2a-protocol-surpasses-150-organizations-lands-in-major-cloud-platforms-and-sees-enterprise-production-use-in-first-year | "more than 150 organizations supporting the standard" | ⚠️ They are **supporters**, not deployments. The same release separately claims "active production deployments across multiple industries" without a count. |
| A8 | A2A joined the **Agentic AI Foundation (AAIF)** as a Growth Stage project in Aug 2026. | A2A blog, 2026-08-27, https://github.com/a2aproject/A2A/blob/main/docs/blog/posts/a2a-joins-aaif.md | "officially been accepted as a Growth Stage project at the Agentic AI Foundation (AAIF)" | ✅ Say "governed under the Linux Foundation's AAIF", not "Google's protocol". |
| A9 | In v1.0 the JSON-RPC methods are **`SendMessage`**, **`SendStreamingMessage`** and **`GetTask`** (PascalCase); `message/send` and `message/stream` are the v0.3 names. | A2A spec at tag v1.0.1, https://github.com/a2aproject/A2A/blob/v1.0.1/docs/specification.md (method mapping table and §9.4) | "PascalCase method names matching gRPC conventions (e.g., `SendMessage`, `GetTask`)" | ✅ Use the v1.0 names in REPORT and slides unless the SDK negotiates v0.3. |
| A10 | v1.0 task states are enum values such as **`TASK_STATE_COMPLETED`**, `TASK_STATE_WORKING`, `TASK_STATE_FAILED`. | same as A9 | "terminal state (`TASK_STATE_COMPLETED`, `TASK_STATE_FAILED`, `TASK_STATE_CANCELED`, `TASK_STATE_REJECTED`)" | ✅ "completed" in prose is fine; logs should keep the raw wire value. |
| A11 | In a v1.0 Agent Card, `protocolVersion` and `url` sit **inside each `supportedInterfaces[]` entry**, with a `protocolBinding`; the first entry is the preferred interface. | same as A9 | `"supportedInterfaces": [{"url": …, "protocolBinding": "JSONRPC", "protocolVersion": "1.0"}]`; "The first entry in `supportedInterfaces` represents the preferred interface" | ✅ Our `agents/cards/*.json` still use the v0.3 shape (top-level `protocolVersion`, `url`): Vũ to fix. |

## 2. SDK and frameworks

| # | Fact | Source | Quote / evidence | Status |
|---|---|---|---|---|
| F1 | `a2a-sdk` (Python) latest **1.4.1**, uploaded 2026-12-08; 1.0.0 uploaded 2026-04-20; needs Python ≥ 3.10. | PyPI JSON, https://pypi.org/pypi/a2a-sdk/json | `info.version = 1.4.1`; release `1.0.0` upload_time 2026-04-20T15:34:11 | ✅ |
| F2 | `google-adk` latest **2.16.1** (2026-12-10); Python ≥ 3.11. | https://pypi.org/pypi/google-adk/json | `info.version = 2.16.1` | ✅ |
| F3 | ADK's A2A support is **not** labelled experimental for Python; it **is** experimental in Go, Java and Kotlin. | ADK docs, https://adk.dev/a2a/ (google.github.io/adk-docs/a2a/ redirects here) | "A2A support is experimental in ADK Go, ADK Java, and ADK Kotlin." | ⚠️ The page does not say "stable" for Python either. Write "not marked experimental". |
| F4 | `langgraph` latest **1.3.2** (2026-12-10); Python ≥ 3.11. | https://pypi.org/pypi/langgraph/json | `info.version = 1.3.2` | ✅ |
| F5 | LangGraph's native A2A endpoint lives in **LangSmith Agent Server** (`langgraph-api`), not in the `langgraph` library; it speaks the v1.0 JSON-RPC binding only. | LangChain docs, https://docs.langchain.com/langsmith/server-a2a | "Agent Server speaks the A2A v1.0 JSON-RPC binding and also accepts the v0.3 method names"; "gRPC and HTTP+JSON are not implemented" | ✅ This is why our order agent is exposed through `a2a-sdk` (PLAN §1.1). |
| F6 | `crewai` latest **1.15.51** (2026-12-08); requires **Python < 3.14** (≥ 3.10). | https://pypi.org/pypi/crewai/json | `requires_python = "<3.14,>=3.10"` | ✅ **Blocks Python 3.14**: README must pin 3.12 or 3.13. |
| F7 | CrewAI supports A2A as client and server via the `crewai[a2a]` extra, which needs `a2a-sdk`. | CrewAI docs, https://docs.crewai.com/en/learn/a2a-agent-delegation | "A2A delegation requires the `a2a-sdk` package"; "operate as A2A-compliant server agents" | ✅ Note: "`crewai.a2a.config.A2AConfig` is deprecated and will be removed in v2.0.0." |

## 3. Security references

| # | Fact | Source | Quote / evidence | Status |
|---|---|---|---|---|
| S1 | OWASP Top 10 for Agentic Applications (for 2026) was published **2025-12-09**. | OWASP GenAI, https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/ | Page dated "December 9, 2025" | ✅ |
| S2 | **ASI07** Insecure Inter-Agent Communication · **ASI08** Cascading Failures · **ASI10** Rogue Agents. | OWASP GenAI blog, 2025-12-09, https://genai.owasp.org/2025/12/09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/ | "ASI07 – Insecure Inter-Agent Communication", "ASI08 – Cascading Failures", "ASI10 – Rogue Agents" | ⚠️ Names read in the official blog post; check the PDF once before quoting any description. |

## 4. Papers (arXiv metadata read through the arXiv API)

| # | Fact | Source | Quote / evidence | Status |
|---|---|---|---|---|
| P1 | False success: an agent claims completion while the environment shows otherwise. **75.8%** is the share of failures that were false successes **among AppWorld self-assessing coding-agent trajectories with explicit status claims**; it is 45–48% in single-control τ²-bench domains and 3% in dual-control telecom. | Advani, *From Confident Closing to Silent Failure: Characterizing False Success in LLM Agents*, arXiv:2606.09863 (v1, 2026-06-01), https://arxiv.org/abs/2606.09863 | "75.8% among AppWorld self-assessing coding-agent trajectories with explicit status claims" | ⚠️ Never quote 75.8% alone: always with its scope, and say it is the high end of 3–75.8%. |
| P2 | LLM judges do not catch false success well (AUROC ≤ 0.65 on τ²-bench). | same as P1 | "no configuration … exceeds AUROC 0.65 on tau2-bench" | ✅ Supports checking state, not text. |
| P3 | A2ABreak finds **11 new vulnerabilities** in the A2A spec, including data exfiltration through rogue agents advertising unattested capabilities. | Lotfi, Rahman, Karim, Bertino, *A2ABreak: Systematic Security Analysis of the A2A Protocol*, arXiv:2609.10871 (v1 2026-09-09; we read v3), https://arxiv.org/abs/2609.10871 | "uncovers 11 new vulnerabilities"; "data exfiltration through rogue agents advertising unattested capability claims" | ✅ Basis for fault L3. |
| P4 | Agent Card natural-language fields can steer agent selection before invocation; 10 manipulation attack classes; 310 public Agent Cards collected. | Guirao Aguilera, Misra, Lopez-Morales, *We Have All the Cards …*, arXiv:2611.18887 (v1, 2026-11-13), https://arxiv.org/abs/2611.18887 | "Agent Cards contain attacker-controllable natural-language fields that may influence agent selection before a provider is invoked" | ✅ Basis for the rogue card winning our router. |
| P5 | MAST: 14 failure modes in 3 categories, one of which is **task verification**; 1600+ annotated traces across 7 MAS frameworks. | Cemri et al., *Why Do Multi-Agent LLM Systems Fail?*, arXiv:2503.13657 (we read v3), https://arxiv.org/abs/2503.13657 | "14 unique modes, clustered into 3 categories: (i) system design issues, (ii) inter-agent misalignment, and (iii) task verification" | ✅ Basis for faults L1, L2. |

## 5. GitHub issues (real-world evidence for the fault model)

| # | Fact | Source | Quote / evidence | Status |
|---|---|---|---|---|
| G1 | In `a2a-python`, a cancel or producer failure wrote the terminal state to the store but not to active streams, so a streaming client saw `WORKING` and then the stream ended. | a2aproject/a2a-python#1175 (opened 2026-08-10; **closed by the stale bot as not planned** on 2026-09-30, no fix linked), https://github.com/a2aproject/a2a-python/issues/1175 | "receives the initial `Task` in `WORKING` and then the stream ends" | ⚠️ Basis for F1. Say "reported; closed as stale without a fix". Never "fixed". |
| G2 | In kagent, a client disconnect during streaming could lose the terminal state, so `tasks/get` returned `working` forever although the work had finished. | kagent-dev/kagent#2447 (opened 2026-08-14; **closed by the stale bot as not planned** on 2026-10-22, no fix linked), https://github.com/kagent-dev/kagent/issues/2447 | "Subsequent tasks/get calls therefore return working indefinitely" | ⚠️ Basis for F1 (`F1_written`). Same wording rule as G1. |
| G3 | The A2A spec has no reliable stream resumption yet: no per-task event ordering, no resume cursor. | a2aproject/A2A#1986, epic, **open** (opened 2026-06-25), https://github.com/a2aproject/A2A/issues/1986 | "Clients today cannot reliably recover a streaming task across a disconnect" | ✅ |
| G4 | In `a2a-rs`, a task whose executor fails stayed SUBMITTED/WORKING forever. | a2aproject/a2a-rs#431 (opened 2026-11-01; **closed as completed** on 2026-11-03), https://github.com/a2aproject/a2a-rs/issues/431 | Title: "a task whose executor fails stays SUBMITTED/WORKING forever" | ✅ Basis for F2. The repo is `a2aproject/a2a-rs`, not `EmilLindfors/a2a-rs` (that one has no #431). |

## 6. Corrections found while checking (for AI-LOG and the team)

1. **A2A v1.0 date.** The assistant gave both 12 Mar and 9 Apr 2026. 12 Mar
   2026 is the spec release (A1). 9 Apr 2026 is the Linux Foundation
   one-year press release (A7), not a release.
2. **"150 production deployments" is wrong.** The source says 150+
   *supporting organizations* (A7).
3. **75.8% has a narrow scope** (P1). Quoted bare, it overstates how common
   false success is.
4. **v1.0.1 has two dates** (A5): the notes say 26 May, GitHub published it
   on 28 May.
5. **Governance moved:** A2A joined the AAIF in Aug 2026 (A8).
6. **CrewAI does not install on Python 3.14** (F6). Python 3.14 is this
   machine's default, so README and `pyproject.toml` must pin 3.12/3.13.
7. **The `a2a-rs` issue is in `a2aproject/a2a-rs`** (G4).
8. **"Closed" did not mean "fixed".** The first version of this file said
   G1 and G2 were "since closed". On 2026-12-14 we read their timelines: a
   stale bot closed both as *not planned*, with no fix linked. Only G4 was
   closed as completed. Cite G1/G2 as reported failures that were never fixed
   upstream, G4 as a failure that was fixed.
9. **Our contract used v0.3 method names.** CONTRACTS.md said `message/send`
   and `message/stream`; v1.0 uses `SendMessage` and `SendStreamingMessage`
   (A9). Fixed in CONTRACTS.md.
10. **Our Agent Cards have the v0.3 shape** while claiming v1.0 (A11).

## 7. Still to check

- [ ] H3': the exact versions in `uv.lock` once Vũ/Linh create it, and the A2A
      wire version the SDK actually negotiates. Replace §2's "latest" with those.
- [ ] The OWASP PDF wording for ASI07/08/10 before quoting any description (S2).
- [ ] Any new fact added to REPORT.md or the slides after 2026-12-11.
