# Confirmation and Save integration contract

This contract connects Thái's agent output to Linh's confirmation flow without exposing drafts to the group.

## Draft handoff

The agent service inserts a draft into the `drafts` store passed to `createConfirmationApi`:

```js
{
  id: 'stable-plan-id',
  ownerId: 'verified-session-user-id',
  groupId: 'verified-session-group-id',
  phase: 'candidate-review',
  budget: { kind: 'group', totalVnd: 4000000, memberCapsVnd: [1000000, 900000] },
  run: { toolCalls: 5, repairRounds: 0, elapsedMs: 1200, limitHit: null },
  candidates: [
    {
      placeId: 'checked-place-id',
      name: 'Place name',
      score: 8.5,
      reasoning: 'One sentence based only on checked place data and interests.',
      timeOfDay: 'morning'
    }
  ]
}
```

`candidates` must contain 8 to 12 distinct checked place IDs. Scores are between 0 and 10. `ownerId` and `groupId` come from the authenticated session, not model arguments.

The schedule shape is `{ stops: [{ placeId, itemIds, startAt, endAt }] }`. Times include an explicit offset. The browser always displays and writes Vietnam time (`+07:00`). Spending comes only from `computeSpending` in contract C2.

If the agent reaches the repair, tool-call, or time limit, set `run.limitHit`. The user may inspect and edit that best draft, but the screen shows a red warning and `POST /plans/{id}/save` refuses to share it with rule `limit-warning`.

## Schedule callback

Pass `buildSchedule` to `createConfirmationApi`. It may be asynchronous and receives:

```js
{
  planId,
  ownerId,
  groupId,
  candidates,
  pinnedPlaceIds,
  run
}
```

`candidates` already excludes every removed place. Return `{ schedule, run }`, with the counters accumulated across both phases. The schedule must contain every pinned place and no removed place. The confirmation API repeats the strict shape and selection checks on the generated schedule, every manual edit, and the exact Save body.

The schedule review response includes retained candidate places and their real menu items. The browser presents place names and menu checkboxes with prices instead of raw ID inputs.

## Browser and direct-request routes

| Method and route | Access before Save | Purpose |
|---|---|---|
| `GET /plans/{id}/candidates` | Owner only | Read 8 to 12 scored candidates. |
| `POST /plans/{id}/candidates/confirm` | Owner only | Submit `pinnedPlaceIds` and `removedPlaceIds`, then build the schedule. |
| `GET /plans/{id}` | Owner only | Review the private schedule and code-calculated per-person spending. |
| `PUT /plans/{id}/schedule` | Owner only | Store a manual edit and recalculate the estimate. This does not share anything. |
| `POST /plans/{id}/save` | Owner only | Validate the exact request body in the backend, then persist one shared schedule. |
| `GET /plans/{id}` | Group members after Save | Read the shared schedule. |

Confirming answers `422` `schedule-not-possible`, with the agent's `code` (`too-many-pins` or `no-stop-fits`) and message, when the confirmed places cannot be scheduled. The draft stays in candidate review. Any other build failure is `502` `schedule-build-failed`.

Unauthorized draft reads return `404` so the endpoint does not reveal that another member's draft exists. Identity always comes from the HTTP authentication boundary.

## Save behavior

Save calls `validatePlanForSave` on the exact user-edited request body. A failure returns RFC 9457 problem details with the named `rule`, and no shared plan is created. A successful first Save returns `201`. Later Save requests from the owner return `200` with the original shared schedule and do not create or overwrite another schedule.

The API defaults to in-memory maps. For deployment, use `JsonMapStore` for the group store, drafts, and shared plans. Every group change, candidate confirmation, manual edit, and successful Save calls `set`, so group identities and plan authorization survive process restarts. Put all three files on persistent host storage, not an ephemeral container filesystem. Run one server instance only; this JSON adapter does not coordinate concurrent processes.
