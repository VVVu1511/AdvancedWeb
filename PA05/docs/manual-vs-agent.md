# Agent mode compared with manual mode

Owner: Hùng Linh. Criterion 4 evidence must come from the public deployment running the `pa5` tag. This file defines the fixed experiment before any result is collected; numbers are added only from `run.opened` and `plan.saved` lines returned by `/ops/events?id=<run id>`.

## Method

- Run each request once in agent mode and once in manual mode: 10 matched pairs, 20 saved plans.
- Use the same account, group, dates, hours, starting place and intended stops for both halves of a pair.
- Use at least two accounts. The executor records whether they saw the request before starting it.
- To reduce learning-order bias, run agent first for `r01`–`r05` and manual first for `r06`–`r10`.
- Start every run through `POST /runs` with its request reference. Its returned id is also the plan id.
- Plan time is `plan.saved.time − run.opened.time`, not browser stopwatch time and not agent execution time.
- A refused or abandoned attempt is recorded but is not silently replaced. A replacement gets a suffix such as `r03-retry1` and both traces remain evidence.
- The comparison statistic is `median(agent plan time) ÷ median(manual plan time)`. With 10 values, the median is the mean of the fifth and sixth values after sorting.
- The qualitative review names at least one request where the agent loses and explains the observed cause using its trace and final schedule.

## Fixed requests

All dates are repeatable after submission and are not in the past at the 24 December recording.

| Ref | Date(s) | Hours | Start | Party | Goal | First mode |
|---|---|---|---|---|---|---|
| r01 | 2027-01-02 | 08:00–18:00 | `p014` | group | History and culture, ordinary budget | agent |
| r02 | 2027-01-03 | 09:00–20:00 | `p020` | group | Nature, photography and a meal | agent |
| r03 | 2027-01-04 | 08:00–18:00 | `p013` | solo | Museums and art on Monday | agent |
| r04 | 2027-01-05 | 10:00–22:00 | `p079` | group | Food, café and nightlife | agent |
| r05 | 2027-01-06 | 08:00–20:00 | `p017` | solo | Tight 150,000 VND budget | agent |
| r06 | 2027-01-07 | 09:00–21:00 | `p015` | group | Architecture, shopping and religion | manual |
| r07 | 2027-01-08 | 13:00–18:00 | `p013` | group | Short museum afternoon | manual |
| r08 | 2027-01-09 | 06:00–09:00 | `p014` | group | Narrow morning window | manual |
| r09 | 2027-01-09, 10, 11 | 08:00–20:00 | `p014` | group | Three-day mixed-interest trip | manual |
| r10 | 2027-01-10 | 08:00–18:00 | `p057` | group | Far starting point | manual |

The executor must translate each goal into the same checked interest tags for both modes. Manual mode does not call a model, but the intended stops should follow the goal rather than copy the agent output.

## Production evidence

Run on the public Railway deployment on 24/12/2026. Hùng Linh executed the fixed protocol through the public HTTP interface; every request was known in advance because this file fixed them before the run. The exact source lines are in [`manual-vs-agent-events-2026-12-24.jsonl`](manual-vs-agent-events-2026-12-24.jsonl).

| Ref | Executor | Saw request before? | Agent run id | Agent ms | Manual run id | Manual ms | Difference and observed reason |
|---|---|---|---|---:|---|---:|---|
| r01 | Hùng Linh | yes, fixed protocol | `2f04e3ff-64d4-4bf3-ab12-ce0c04d37886` | 7,109 | `68f01dce-597c-4340-95c0-3e052dc59dcb` | 1,839 | Agent +5,270 ms. |
| r02 | Hùng Linh | yes, fixed protocol | `0e57e022-7794-41cb-b8a3-08cfee161c0e` | 3,851 | `a01df65f-7bef-4767-9d65-7a975d99dc96` | 1,603 | Agent +2,248 ms. |
| r03 | Hùng Linh | yes, fixed protocol | `f1fbc320-27fa-48aa-836d-01e520b6b504` | 3,382 | `1fb12440-01c8-440f-b685-8a9e244f4a1c` | 1,601 | Agent +1,781 ms. |
| r04 | Hùng Linh | yes, fixed protocol | `fe140ab4-1e15-46e6-addd-67764e485180` | 4,492 | `1336cb9f-3e48-47a1-b90f-73f8bc8872ba` | 2,121 | Agent +2,371 ms. |
| r05 | Hùng Linh | yes, fixed protocol | `de365574-aa4f-4d65-99f4-ccc3f28abe41` | 6,294 | `8cc5a77a-15a9-4ba5-b27c-adc480f79fdb` | 1,579 | Agent +4,715 ms. |
| r06 | Hùng Linh | yes, fixed protocol | `aa593fee-9d76-4906-8ef2-aed2f300ac49` | 11,550 | `fc7cdbda-3fc9-494d-93c6-8d528ae9803f` | 1,584 | Agent +9,966 ms. |
| r07 | Hùng Linh | yes, fixed protocol | `73d5f07f-edce-4b4a-bba1-a661c671bc8d` | 5,007 | `d3570b7b-b1c5-4441-b02d-871519b6e410` | 1,238 | Agent +3,769 ms. |
| r08 | Hùng Linh | yes, fixed protocol | `20a254f4-91e8-442b-9cf5-5d0b443b23c9` | 3,340 | `0cfa5c93-17fb-468f-8efd-d7900a29599f` | 1,400 | Agent +1,940 ms. |
| r09 | Hùng Linh | yes, fixed protocol | `344d61d8-e8d5-4378-b37b-16363d1ae53c` | 12,078 | `600d80f1-d36f-481d-b12f-f81db48223f2` | 1,480 | Agent +10,598 ms: its model scoring call alone took 10,861 ms (3,161 input and 775 output tokens); manual mode selected one checked stop per day without that call. |
| r10 | Hùng Linh | yes, fixed protocol | `66f3e20e-c991-4390-b5f2-e8afce350dcc` | 3,839 | `a9205d7f-4425-4654-854b-a5b6b64f41cf` | 1,711 | Agent +2,128 ms. |

### Raw log lines

The evidence file contains exactly the 40 production lines used: `run.opened` and `plan.saved` for each mode and request. The full r09 trace remains queryable at `/ops/events?id=344d61d8-e8d5-4378-b37b-16363d1ae53c` with the admin account.

## Result

The median agent plan time was **4,749.5 ms**. The median manual plan time was **1,592.5 ms**. Agent ÷ manual was therefore **2.98×**. All 20 measured attempts reached `plan.saved`; one earlier agent attempt for r01 was refused before a plan began because the persisted account belonged to two groups and the request omitted `groupId`. The measured rerun explicitly named the fully capped demo group, as every later request did.

The clearest agent loss was r09, the three-day request: 12,078 ms against 1,480 ms manually. Its trace attributes 10,861 ms to Gemini scoring, while schedule construction took 3 ms after the model result. The manual plan was quicker because the operator directly chose one valid checked stop for each date. This comparison measures completion time, not itinerary quality; agent mode also supplied scored alternatives and reasoning that manual mode did not.
