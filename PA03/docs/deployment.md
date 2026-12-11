# PA#3 deployment and release

The application runs as one Node.js process because `JsonMapStore` uses local files. The host must keep one machine running and mount persistent storage at `/data`.

## Blocker

Deployment requires `ANTHROPIC_API_KEY`. Production startup intentionally refuses a missing key. As of 11/12/2026, the key exists only in the ignored local `.env` and has not been printed, committed or uploaded. Fly validated `fly.toml.example` but refused app creation because the account needs a payment method or prepaid credit. Add billing in the Fly dashboard before running the commands below.

## Fly.io procedure

1. Copy `fly.toml.example` to `fly.toml` and replace the app name.
2. Create the app and one 1 GB volume in Singapore:

```sh
fly apps create <app-name>
fly volumes create pa3_data --app <app-name> --region sin --size 1
```

3. Add the model key as a server secret. Never put it in `fly.toml`, `.env.example`, browser code or Git:

```sh
fly secrets set --app <app-name> ANTHROPIC_API_KEY=<key>
```

4. Deploy from `PA03/` and keep exactly one machine:

```sh
fly deploy --app <app-name>
fly scale count 1 --app <app-name>
```

Fly volumes are local persistent storage and one volume attaches to one machine. This matches the single-process JSON store but is not horizontal scaling.

## Public verification

- `/healthz` returns `200`.
- Search by type, district, price, weekday and time; open a place and its menu.
- Sign in with all four accounts from `PA3.md`.
- Create a group, join it from the other accounts and set each account's own cap.
- Run one real group plan from request through both confirmations and Save.
- Before Save, a second member gets `404` for the draft. After Save, that member sees the one shared schedule. Saving twice does not duplicate it.
- Direct requests refuse a closed place, an over-cap plan, a short travel gap, invented place and item ids, and a rainy outdoor stop.
- Search all delivered browser JavaScript for `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_` and `VITE_`; there must be no match.

## Recording and release

Record at most five minutes from request to Save on the public deployment. Upload it and add the link to `PA3.md`. Then remove the provisional label from the self-assessment and run:

```sh
npm test
npm run eval:dev
npm run release:check
```

Only after all three pass, tag the exact commit `pa3`, push the tag, and create the submission ZIP including `.git` with the final self-assessed total in its filename.
