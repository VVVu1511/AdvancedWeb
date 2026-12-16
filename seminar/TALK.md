# Recorded seminar talk

The team must record and upload the final human presentation. Replace the line
below with the public URL after verifying it in a signed-out browser.

Recording: **PENDING HUMAN RECORDING**

## Timed script (7:30 plus 0:30 buffer)

| Time | Speaker | Slides | Cue |
|---|---|---|---|
| 0:00–1:30 | Thái | 1–3 | Ask whether a remote completion should be trusted; explain false success; compare trust with verify |
| 1:30–3:30 | Vũ | 4–6 | Explain replay architecture, injected faults, paired controls and the one-command run |
| 3:30–5:30 | Linh | 7–9 | Show a real event, explain DB-grounded labels, then present the headline and cost |
| 5:30–7:30 | Thái | 10–12 | Explain W sensitivity, recommend when to verify, cover limits and payload leakage, then end on the one-sentence recommendation |

Required spoken numbers from `results/summary.md`:

- Silent wrong orders: 13.5 [12–16] to 0 [0–0] per 100 tasks.
- Injected lies caught: 0% to 100%.
- Median latency: 8 [8–8] to 107 [99–109] ms.
- False alarms: 0 to 5 [3.5–7] per 100 tasks.
- At W = 1000 ms, verify false alarms fall to a median 0 per 100 tasks.
- At W = 1000 ms, verify latency p95 rises from 310 ms to 1010 ms; p50 stays
  107 ms (`results/analysis.json`, `latency_p95` by W).

## Thái's slide-by-slide cues

Spoken in Vietnamese. Each number comes from `results/summary.md` or
`results/analysis.json`; the source of each fact is in `docs/sources.md`.

| Time | Slide | Cue |
|---|---|---|
| 0:00–0:20 | 1 | Name the team. Ask the question with its units: silent wrong orders per 100 tasks, median latency in ms, false alarms per 100 tasks |
| 0:20–0:55 | 2 | A2A v1.0 is the stable release of 12 March 2026 [S-A1]. Three ways a `completed` state can be wrong: false success [S-P1], a poisoned Agent Card routing to a rogue agent [S-P3, S-P4], a lost outcome stream (real issues closed as stale, never fixed [S-G1, S-G2]) |
| 0:55–1:30 | 3 | The policies differ only in the outcome check. Prediction committed before the runs (`4d7c1d6`, before `freeze-v1`): trust about 14 silent wrong per 100 (12 lies + about 2 duplicates), verify about 0, at the price of one DB read and false alarms when W is shorter than the lag. Hand over to Vũ |
| 5:30–6:15 | 10 | W is how long verify waits for the replica. False alarms 88.5 → 31 → 5 → 0 per 100 for W = 0, 100, 300, 1000 ms; silent wrong stays 0. The cost of a long W is the tail: p95 310 → 1010 ms, because a task with no stored order waits the full W. False alarms stay about 6 per 100 at fault rate 0, so they come from lag, not from faults |
| 6:15–6:55 | 11 | Recommendation and the three cases not to use it; add the read credential and schema coupling |
| 6:55–7:20 | 12 | Verify does not stop leakage: a median 7 payloads reach the rogue agent under both policies, so Agent Card signing is still needed. Limits: replay on one machine, no SDK interoperability claim, independent faults, no live LLM; trust's 8 ms is local |
| 7:20–7:30 | 11 or 12 | Close: "Verify when the side effect is costly and you can read the system of record; choose W from the real lag. At W = 300 ms, silent wrong orders fell from 13.5 to 0 per 100 tasks for +99 ms median latency and 5 false alarms per 100 tasks." |

## Before publishing the link

- One video, at most 8:00, every member speaking their part.
- Slides shown full screen from the committed `slides.pdf`; numbers readable at 1080p.
- Upload as an unlisted YouTube video or a Drive file shared with anyone who has the link.
- Open the link in a signed-out browser, then replace the PENDING line above.
- Write the times of the question, the log, the headline and the recommendation into
  `SELF_ASSESSMENT_REPORT.md` criterion 4.
