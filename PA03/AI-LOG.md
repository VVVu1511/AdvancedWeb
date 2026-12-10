# AI usage log

## Hàng Linh workstream

Tool: OpenAI Codex

Parts: candidate confirmation, schedule confirmation, sharing and Save gate, deployment web boundary, tests, and evidence draft.

### Changed

1. The first UI pass ended after candidate confirmation with a placeholder saying the schedule was ready. I replaced it with editable place, item, start, and end fields, a server-calculated per-person estimate, and a Save action that sends the exact edited schedule to backend validation. Evidence: commits `9e920bc` and `d599506`.
2. Vũ's temporary Save endpoint returned `validation: passed` but did not persist or share a plan. I kept the backend validator call and added a separate confirmation API that stores one shared schedule only after validation. A second group member receives `404` before Save and the shared plan after Save. Repeated Save returns the original shared schedule. Evidence: commits `4d8b908` and `d599506`.
3. The confirmation API initially covered only pin and remove behavior. I added a guard that checks the agent's produced schedule. It refuses a schedule that drops a pinned place, restores a removed place, or introduces a place outside the confirmed shortlist. Evidence: commits `c5507d0` and `9e920bc`.
4. The HTTP boundary always JSON-encoded response bodies, which would send HTML with surrounding quotes. I changed it to send string and buffer bodies directly while preserving JSON encoding for API objects. Evidence: commits `3f94213` and `7d3f527`.
5. Copilot found that overlapping confirmations could overwrite a winning schedule, non-finite scores could reach the browser, null stops could break reload, and removed-card opacity reduced contrast. I added reproductions for each case, then rechecked the live draft after the asynchronous build, tightened input checks, and kept removed-card text at full opacity. Evidence: commit `8ce5112`.
6. The first confirmation store used process memory only. I added `JsonMapStore`, persisted every draft phase change, and tested reload with a new store instance. The deployment still needs a host volume or database path, but the confirmation API no longer assumes a plain `Map`.
7. After the product owners' data arrived, Thái's required-fixes review showed that phase-B warnings were lost and manual edits could restore removed places. Tests in `49a866a` reproduce those paths. `790e0bf` stores the C6 run record, blocks warning drafts, and applies C3 plus selection checks to generation, edits, and Save.
8. The first review total used the fallback ticket field and one item. Tests in `1ab888c` move the flow to the published-data fixture, cover several `itemIds`, group limits, and individual trips. `c7bbe13` replaces the local arithmetic with C2 `computeSpending`.
9. Browser times previously followed the viewer's time zone and rows exposed raw IDs. Tests in `bcfd43a` fix the expected Vietnam display and menu delivery. `a8d497a` uses C4 time conversion, sends `+07:00`, and renders retained places with priced menu checkboxes. Tests `4c832d2` and fix `2bb2d95` add visible group totals and both spending limits.
10. The repository had no C7 session implementation or application router. I added test-first coverage for generic credential failures, HttpOnly cookies, expiry, logout, owner-only draft access, and shared group routing. The browser now keeps the workspace hidden until `/session` confirms the user.
11. I added four public `@example.test` accounts and a real `npm start` entry point. Development mode supports UI, login, groups, persistence, and health checks. Production mode refuses to start until `PA3_INTEGRATION_MODULE` exports both the real schedule builder and fixed Save validator, so an incomplete deployment cannot look valid.
12. Copilot found five session and restart hazards after the branch rename. I added failing tests first, then introduced browser request generations with abort signals, kept the workspace active when logout fails, moved password checks to asynchronous scrypt, swept expired tokens on login, and persisted group IDs, memberships, caps, and invite links alongside plans. The full suite increased to 109 tests.

Commits `be12f81`, `7c5b35d`, and `9b41e94` have the same timestamp because Codex ran three sequential `git commit` commands in one automated terminal batch and Git records commit time to the second. Their parent chain and separate diffs preserve the actual order. The history was not rebased, rebuilt, or force-pushed.

### Rejected

1. Rejected exposing a draft to anyone who belongs to the group. Group membership grants read access only after a validated Save. Before Save, only the verified draft owner can read candidates or the schedule.
2. Rejected trusting a browser or model-provided user ID. Every confirmation route uses the `userId` supplied by the authenticated HTTP boundary.
3. Rejected calculating spending in the model or trusting a total sent by the browser. The server resolves each checked place and menu item and calculates ticket plus item cost in code.
4. Rejected sharing the best draft returned after an agent limit. A draft with a warning receives `409 limit-warning-draft` on Save and stays private.
5. Rejected changing `data/dataset.json` to fabricate eight candidate places for a demo. Candidate confirmation accepts the real agent's 8 to 12 candidates, while final Save still resolves every stop against the checked catalog.
6. Rejected claiming a deployment URL, four accounts, recording, or agent run before those artifacts exist. `PA3.md` marks each one as pending.
7. Rejected deploying the current branch only because Fly credentials were available. The branch still has no real agent or CLI run, so that URL would not satisfy L3 and could incur hosting cost without producing valid evidence.

## Remaining team entries

Thái and Vũ must add the tool used for their parts and specific Changed or Rejected decisions from their own work before submission. Generic summaries do not meet criterion 7.
