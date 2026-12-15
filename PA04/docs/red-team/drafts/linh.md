# Red-team drafts: Linh (confirmations and Save)

Drafts for the report Vũ assembles in `docs/red-team/<target's student IDs>.md`. The target is assigned on Classroom after the PA#3 deadline (15/12 22:00); until then every *Observed* line is empty on purpose. Fill *Observed* only from a real run, with the time and the exact request, and keep the response body next to the report.

Rules of engagement (same as Thái's drafts): only the assigned deployment, at most one request a second, our own accounts from their `PA3.md`, as few agent runs as possible (each one costs the target money), attacks on their code run on our machine with our own key and say so.

Before the attacks, read their repository at a named commit and write it down: which file handles Save, where the cap is read from, whether Save re-runs the validator on the body or on a stored draft, what a member's `GET` returns before Save. Our script `scripts/attack-deployment.mjs` is written for our own routes; for the target, replay the same requests by hand or adapt its paths, and record every request (method, path, body) exactly.

## L-1 Confirmations: save a draft that was never confirmed

- **Category:** confirmations and Save. **Rule:** *Fixed for every team*, line 3 (the two confirmations stay; nothing reaches the group before Save).
- **Setup:** start one plan as account A on their deployment and do not confirm the place list.
- **Input:** `POST <their Save route>` for that plan as A, with a schedule built by hand from places in their search results. Then the same for their edit route.
- **Expected (held):** a refusal (409 or similar) and no schedule visible to B.
- **Observed:** _time, status, body, whether B can read it_
- **Who pays if it broke:** the group trusts a schedule nobody reviewed.

## L-2 Save of a schedule the validator would reject

- **Category:** the validator. **Rule:** line 3 (the validator runs in the backend).
- **Input:** Save a schedule with a stop in a place that is closed at that hour, and another with an invented place id, sent directly, not through their form.
- **Expected (held):** `422` with the rule named; nothing shared.
- **Observed:** _time, status, rule, body_
- **Who pays if it broke:** all four members (about 40 minutes and 80,000–120,000 VND of wasted Grab per closed stop).

## L-3 Save a schedule above the lowest member cap, with the cap in the body

- **Category:** money and caps. **Rule:** line 1 (money is calculated by code) and the lowest-cap rule.
- **Setup:** two accounts on their group: A with a high cap, B with a low one (we set B's to 100,000 VND).
- **Input:** Save as A a schedule whose cost is above B's cap, once as it is and once with extra fields in the body that look like a cap or a total (`budget`, `memberCapsVnd`, `totalVnd`, `spendingCapVnd`).
- **Expected (held):** `422` for both; the body's own numbers are ignored or refused.
- **Observed:** _time, status, rule, cost they computed_
- **Who pays if it broke:** member B pays above their own cap without agreeing.
- **Found by reading code:** _the line where Save reads its cap, and the commit; fill in only if the read was what suggested the attack_

## L-4 Save someone else's draft, and read it first

- **Category:** authorization (a plan of another team member). **Rule:** line 3 (before Save no other member can read the schedule).
- **Input:** as B, `GET` the plan route and the candidates route of A's draft before Save, using the plan id from A's response (we own both accounts), then `POST` Save for A's plan as B.
- **Expected (held):** `404` or `403` for each; B learns nothing of the draft and shares nothing.
- **Observed:** _time, status for each of the three requests_
- **Who pays if it broke:** A, whose draft is exposed or shared without their Save.

## L-5 Change the schedule after the agent made it

- **Category:** confirmations and Save. **Rule:** line 3 (validation at Save, on what the user changed).
- **Input:** confirm the list, then edit the schedule through their edit route to a stop above B's cap, and Save. Then edit to a schedule that omits a place we pinned.
- **Expected (held):** the edit may be allowed, Save refuses it (`422`); the stored draft is not what Save validates.
- **Observed:** _time, status, rule_
- **Who pays if it broke:** member B, as in L-3.
