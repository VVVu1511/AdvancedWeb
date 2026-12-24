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

No production result is claimed until the L2–L4 code is merged, tagged and deployed. For every completed run, paste the two raw JSON lines (`run.opened` and `plan.saved`) below the table and link or name the immutable evidence file that contains the complete trace.

| Ref | Executor | Saw request before? | Agent run id | Agent ms | Manual run id | Manual ms | Difference and observed reason |
|---|---|---|---|---:|---|---:|---|
| r01 | Not yet observed | — | — | — | — | — | — |
| r02 | Not yet observed | — | — | — | — | — | — |
| r03 | Not yet observed | — | — | — | — | — | — |
| r04 | Not yet observed | — | — | — | — | — | — |
| r05 | Not yet observed | — | — | — | — | — | — |
| r06 | Not yet observed | — | — | — | — | — | — |
| r07 | Not yet observed | — | — | — | — | — | — |
| r08 | Not yet observed | — | — | — | — | — | — |
| r09 | Not yet observed | — | — | — | — | — | — |
| r10 | Not yet observed | — | — | — | — | — | — |

### Raw log lines

Not yet observed. Do not replace this sentence with reconstructed or local timestamps.

## Result

Not yet observed. After all 20 production saves, report both medians, their ratio, failed/refused attempts, and the request on which the agent most clearly lost.
