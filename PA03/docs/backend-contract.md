# Vũ backend contracts (V1–V4)

These modules are the PA#3 contracts supplied to the agent and confirmation/save workstreams. They contain no model call and do not share a draft; the final UI/save flow must call the validator on the exact user-edited payload immediately before persistence.

## Checked-place catalog

The authoritative shared contracts are in [`contracts.md`](contracts.md). `loadDataset(directory)` loads the product owners' `shared-data/` through C1 and `createCatalog(data)` exposes:

- `search({ type, district, priceLevel, openAt })`, returning only eligible places;
- `detail(placeId)` and `menu(placeId)` for an eligible place;
- `place(placeId)`, `travelMinutes(fromPlaceId, toPlaceId)`, and `weatherAt(isoTime)` for backend tools and validation.

A place is eligible according to C1; `openAt` uses C4 Vietnam local time. Money, schedule shape, weather and budgets use C2, C3 and C9 respectively.

## Place search and detail over HTTP

`src/places-api.mjs` serves the catalog to the browser. Both routes are public and read-only, because the place data holds nothing personal and is in the repository; any other method gets `405`.

- `GET /places?type&district&day&time&priceLevel&q` returns `{ count, places, options: { types, districts } }`. Each place has `id`, `name`, `nameEn`, `type`, `district`, `priceLevel`, `ticketPriceVnd`, `setting`, `typicalDurationMin` and `interests`, and, when a day and time are given, `hoursOnDay` and `openPeriod` (`{ day, opens, closes }`, the period that covers that time: the day before's when it runs past midnight, with `closes` after `24:00`). The list is in Vietnamese alphabetical order by name. `district` matches one district exactly, accents and case ignored (`quan 1` is Quận 1, never Quận 10). `day` (`mon` to `sun`) and `time` (`HH:MM`) go together: the server puts them on the week of 7 to 13 December 2026, which has no public holiday, and asks C4's `isOpenAt`, so a midday break, a closed day and a period past midnight all count. `q` matches the Vietnamese or English name, accents ignored, at most 80 characters. An unknown key or a bad value gets `422 invalid-place-search` with the `field`.
- `GET /places/{placeId}` returns the place with its `address`, `description`, `lat`, `lon`, `openingHours` for all seven days, `openingHoursNote`, `menu` (`id`, `name`, `kind`, `priceVnd`) and `photos` (Wikimedia Commons `author`, `license`, `licenseUrl`, `page`). The data's internal fields (`verification`, `notes`, `sources`, `checked_at`) are left out. An unknown or malformed id (a bad `%` escape) gets `404 place-not-found`, as a malformed group id gets `404` (`src/path-segment.mjs`). Good answers of both routes carry `cache-control: public, max-age=300`, because the data does not change while the server runs; errors carry none.

## Groups and caps

`GroupStore` holds a group total and personal caps. A group owner creates invite links; a token lets a user join. `setPersonalCap(groupId, actorId, targetUserId, amount)` succeeds only when `actorId === targetUserId`. The HTTP server defaults to unauthenticated requests; production must inject an `authenticate(request)` function that validates credentials and returns the verified user ID (or `null`). Do not treat a client-provided user ID as a credential:

- `GET /groups` lists the caller's groups; `GET /groups/{groupId}` shows one. Each has `id`, `ownerId`, `totalCapVnd`, `members` (`userId`, `spendingCapVnd`) and `isOwner`. A caller who is not a member gets `404`, so a group id reveals nothing.
- `POST /groups` creates a group with `totalCapVnd`.
- `POST /groups/{groupId}/invites` requires the owner.
- `POST /group-invites/{inviteToken}/join` joins the caller. The group page puts the token in the link's fragment (`/groups.html#join=…`), which the browser never sends to the server, and joins only when the signed-in user presses Join.
- `PATCH /groups/{groupId}/members/{memberId}/cap` permits a caller to change only their own cap; another member receives `403 cap-owner-required`.

## Final Save validation

`validatePlanForSave({ plan, catalog, group })` returns zero or more named failures. It checks, in the backend: existing place/item, full stop intervals within opening hours, motorbike travel time between stops, per-attendee spending against the lowest personal cap and multiplied by group size against the group total, and outdoor stops with rain probability above 60%.

`createFinalSaveApi` provides a temporary integration endpoint, `POST /plans/{planId}/save`, for direct-request verification. The HTTP boundary injects a verified identity; the endpoint authorizes that identity as the draft owner and calls the validator immediately before returning success. Hùng Linh's persistence/share implementation must retain this call and must only share after it returns no failures. On rejection it returns RFC 9457 problem details with a `rule` field (`place-or-item-exists`, `opening-hours`, `travel-gap`, `spending`, or `rain`).
