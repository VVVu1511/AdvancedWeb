# Post-Mortem: CI Eval Gate Lost Model Scoring (2026-12-17)

- **Incident ID:** `INC-2026-12-17-MODEL-GATE`
- **Date:** 2026-12-17 (UTC+7)
- **Author:** Vũ Văn Vũ (`23127543`)
- **Severity:** High (CI quality gate blocked merges; transient model outages caused deterministic gate failures)
- **Status:** Resolved

---

## 1. Summary

On 17 December 2026, the CI quality gate (`PA04 quality gate` / `check:injection`) failed repeatedly because the planning agent fell back to deterministic code scoring (`scoredBy: "code"`) instead of calling a live LLM. First, the Anthropic key failed and all 6 plans fell back to code scoring (`run 49958539922`). After switching the default model provider to Gemini (`a9f937a`), the gate passed once (`run 49973272555`) before failing twice on transient `503 UNAVAILABLE` responses from the Gemini API (`run 49974337665`, `run 49974680905`). Adding exponential-backoff retries to the Gemini adapter (`3ff72f2`) restored green CI runs (`run 49989389212`).

---

## 2. Impact

- **CI / Developer Velocity:** Pull requests to `main` were blocked by the required `PA04 test` / `check:injection` gate between 09:21 and 13:08 UTC+7 on 17/12/2026.
- **User / Deployment Impact:**
  - *Before switching to Gemini:* The CLI/CI command fell back to `scoredBy: "code"` (0 model tokens). Impact on the Railway public deployment before the Gemini switch is **unknown** (deployment logs from that window were not preserved).
  - *During `503 UNAVAILABLE`:* Individual requests in CI (`inj-4` in `run 49974680905`) failed to score via the model after `2465 ms` and fell back to code scoring.

---

## 3. Detection

- **Mechanism:** `evals/check-run.mjs` enforces `MODEL_NOT_USED` (`6a5108f` test, `401b746` code), failing the CI job whenever any plan has `scoredBy !== "model"`.
- **SLO Context (PA#5):** Our PA#5 SLO requires ≥ 90% of plan requests to return within 60 seconds over the trailing 24 hours (`src/slo-alert.mjs`), evaluated after each run.
- **Artifact Retention Gap Identified:** CI run artifacts expire (e.g. `run 49974680905` expires 31/12 11:19). We saved the raw artifact to [`evidence/run-49974680905/`](evidence/run-49974680905/) and added a daily scheduled CI run (`pa05-quality-gate.yml`) so model availability regressions are detected proactively rather than only on PRs.

---

## 4. Timeline (all times UTC+7)

| # | Time (UTC+7) | Event | Evidence |
|---|---|---|---|
| 1 | `2026-12-14 19:02` | Added `MODEL_NOT_USED` rule so CI fails whenever code-scoring fallback is used instead of a live model. | Commits `6a5108f` (test), `401b746` (fix) |
| 2 | `2026-12-17 09:21` | Gate turned red: 6/6 plans scored by code (`MODEL_NOT_USED`). | GitHub Actions run `49958539922` (attempt 1) |
| 3 | `2026-12-17 09:45` | Re-ran the workflow; still red with 6/6 plans scored by code. | GitHub Actions run `49958539922` (attempt 2) |
| 4 | `2026-12-17 11:06` | Switched default model provider to Gemini (`GEMINI_API_KEY` / `gemini-2.5-flash`). | Commit `a9f937a` |
| 5 | `2026-12-17 11:08` | Gate turned green with Gemini scoring all plans. | GitHub Actions run `49973272555` |
| 6 | `2026-12-17 11:16` & `11:18` | Gate turned red again: 1 plan per run fell back to code scoring due to `503 UNAVAILABLE` from Gemini. | Runs `49974337665`, `49974680905`, commit `c32094f`; [`model-log.jsonl`](evidence/run-49974680905/pa04-injection-run/model-log.jsonl) line 5 (`inj-4`, `"The Gemini API answered 503. UNAVAILABLE: This model is currently experiencing high demand..."`, `elapsedMs: 2465`) |
| 7 | `2026-12-17 13:08` | Added exponential-backoff retry on transient `503`/`429` responses in the Gemini adapter; gate turned green. | Commit `3ff72f2`, GitHub Actions run `49989389212` |

---

## 5. Root Cause

1. **Primary (09:21–11:06):** The Anthropic API key used in CI could not complete model calls (reported in `PA04/AI-LOG.md` as `"credit balance is too low"`; original Anthropic billing screenshot / raw HTTP error body is **not preserved** in the run logs). Because `bin/plan.mjs` falls back to `scoredBy: "code"` on model errors, all 6 plans fell back and triggered `MODEL_NOT_USED`.
2. **Secondary (11:16–11:18):** After switching to Gemini (`a9f937a`), the Gemini adapter did not retry transient `503 UNAVAILABLE` responses. A single `503` on `inj-4` (`2465 ms`) immediately triggered `scoredBy: "code"`, failing `check:injection`.

---

## 6. Resolution

- **Provider switch (`a9f937a`):** Added `gemini-model.mjs` and `model-factory.mjs`, defaulting to Gemini when `GEMINI_API_KEY` is present.
- **Artifact preservation (`c32094f`):** Updated `.github/workflows/pa04-quality-gate.yml` to upload `runs/injection` artifacts even on failure (`if: always()`), enabling exact diagnosis of the `503 UNAVAILABLE` error.
- **Transient-error retry (`3ff72f2`):** Updated `gemini-model.mjs` to retry transient `503`/`429` errors with growing backoff, verified green in run `49989389212`.

---

## 7. Prevention & Lessons Learned

- **Keep failure artifacts:** Always upload `model-log.jsonl` and `summary.json` with `if: always()` so root causes are never lost.
- **Retry transient upstream 5xx/429s:** Any external LLM adapter must distinguish permanent `4xx` errors from transient `429`/`503` spikes and retry within the request time budget.
- **Scheduled daily checks (V7):** Added a daily `schedule` trigger to `.github/workflows/pa05-quality-gate.yml` so model availability is tested daily on `main`, independent of PR activity.
- **Evidence gaps explicitly noted:** (1) The exact `"credit balance is too low"` Anthropic error message is referenced from `PA04/AI-LOG.md` only and is not in the saved run logs. (2) Railway deployment impact prior to `11:06` on 17/12 is unknown.
