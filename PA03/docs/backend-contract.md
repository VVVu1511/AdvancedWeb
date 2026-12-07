# Vũ backend contracts (V1–V4)

These modules are the PA#3 contracts supplied to the agent and confirmation/save workstreams. They contain no model call and do not share a draft; the final UI/save flow must call the validator on the exact user-edited payload immediately before persistence.

## Checked-place catalog

`loadDataset(path)` loads an immutable-on-disk JSON data set with `version`, `places`, `travelMinutes`, and `weather`. `createCatalog(dataset)` exposes:

- `search({ type, district, priceLevel, openAt })`, returning only eligible places;
- `detail(placeId)` and `menu(placeId)` for an eligible place;
- `place(placeId)`, `travelMinutes(fromPlaceId, toPlaceId)`, and `weatherAt(isoTime)` for backend tools and validation.

A place is eligible for search or the agent only if it has an ID, a non-negative integer ticket price, weekday opening hours, and one or more menu items with IDs and non-negative integer prices. `openAt` is an ISO timestamp; all opening periods for that weekday are checked, so a midday break is respected. The current `data/dataset.json` is explicitly a small team fallback and must be replaced by the product owners' published data without changing this API.

## Groups and caps

`GroupStore` holds a group total and personal caps. A group owner creates invite links; a token lets a user join. `setPersonalCap(groupId, actorId, targetUserId, amount)` succeeds only when `actorId === targetUserId`. The HTTP server defaults to unauthenticated requests; production must inject an `authenticate(request)` function that validates credentials and returns the verified user ID (or `null`). Do not treat a client-provided user ID as a credential:

- `POST /groups` creates a group with `totalCapVnd`.
- `POST /groups/{groupId}/invites` requires the owner.
- `POST /group-invites/{inviteToken}/join` joins the caller.
- `PATCH /groups/{groupId}/members/{memberId}/cap` permits a caller to change only their own cap; another member receives `403 cap-owner-required`.

## Final Save validation

`validatePlanForSave({ plan, catalog, group })` returns zero or more named failures. It checks, in the backend: existing place/item, full stop intervals within opening hours, motorbike travel time between stops, per-attendee spending against the lowest personal cap and multiplied by group size against the group total, and outdoor stops with rain probability above 60%.

`createFinalSaveApi` provides a temporary integration endpoint, `POST /plans/{planId}/save`, for direct-request verification. The HTTP boundary injects a verified identity; the endpoint authorizes that identity as the draft owner and calls the validator immediately before returning success. Hùng Linh's persistence/share implementation must retain this call and must only share after it returns no failures. On rejection it returns RFC 9457 problem details with a `rule` field (`place-or-item-exists`, `opening-hours`, `travel-gap`, `spending`, or `rain`).
