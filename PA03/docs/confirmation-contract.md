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
  warning: null,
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

If the agent reaches the repair, tool-call, or time limit, set `warning` to the visible red warning. The user may inspect and edit that best draft, but `POST /plans/{id}/save` refuses to share it.

## Schedule callback

Pass `buildSchedule` to `createConfirmationApi`. It may be asynchronous and receives:

```js
{
  planId,
  ownerId,
  groupId,
  candidates,
  pinnedPlaceIds
}
```

`candidates` already excludes every removed place. The returned schedule must contain every pinned place, no removed place, and no place outside the confirmed shortlist. The confirmation API verifies those rules before advancing to schedule review.

## Browser and direct-request routes

| Method and route | Access before Save | Purpose |
|---|---|---|
| `GET /plans/{id}/candidates` | Owner only | Read 8 to 12 scored candidates. |
| `POST /plans/{id}/candidates/confirm` | Owner only | Submit `pinnedPlaceIds` and `removedPlaceIds`, then build the schedule. |
| `GET /plans/{id}` | Owner only | Review the private schedule and code-calculated per-person spending. |
| `PUT /plans/{id}/schedule` | Owner only | Store a manual edit and recalculate the estimate. This does not share anything. |
| `POST /plans/{id}/save` | Owner only | Validate the exact request body in the backend, then persist one shared schedule. |
| `GET /plans/{id}` | Group members after Save | Read the shared schedule. |

Unauthorized draft reads return `404` so the endpoint does not reveal that another member's draft exists. Identity always comes from the HTTP authentication boundary.

## Save behavior

Save calls `validatePlanForSave` on the exact user-edited request body. A failure returns RFC 9457 problem details with the named `rule`, and no shared plan is created. A successful first Save returns `201`. Later Save requests from the owner return `200` with the original shared schedule and do not create or overwrite another schedule.

The API defaults to in-memory maps. For deployment, create separate `JsonMapStore` instances for drafts and shared plans and pass them to `createConfirmationApi`. Every candidate confirmation, manual edit, and successful Save calls `set`, so the JSON snapshots survive process restarts. Put both files on persistent host storage, not an ephemeral container filesystem.
