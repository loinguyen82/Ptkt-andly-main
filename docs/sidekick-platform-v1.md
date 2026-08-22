# SpiderTrend AI Sidekick V1

The V1 cutover uses a server-owned AI run API. The browser sends only the
question, a bounded chart/workspace reference, and the conversation history;
the Pages Function verifies the Supabase session, fetches Binance Futures
quote/candles server-side, calculates the canonical RSI/MACD/Ichimoku context,
then calls VietAPI with `VIETAPI_API_KEY` from the server environment.

## Runtime contract

- `POST /api/ai/chat` returns a queued `runId` and `streamUrl`.
- `GET /api/ai/runs/:runId/stream` emits SSE run/tool/text/action events.
- `GET /api/ai/runs/:runId` returns the bounded run record for the authenticated owner.
- `POST /api/ai/runs/:runId/actions/:actionId/confirm` or `/reject` records an expiring preview decision. If the request lands in another Pages isolate, the action is resolved from the Supabase RPC store.
- All numeric market evidence is attached to the structured response; the
  browser never sends a provider key on this path.
- Scanner, strategy, indicator and alert definitions must pass the JSON DSL
  validators. Custom indicator ASTs are data-only and cannot execute network,
  filesystem, process or database operations.
- Any save/alert/demo-order request is returned as an expiring action preview;
  V1 never places a live broker order. Portfolio reads are Futures Demo only.

## Supabase

Apply `supabase/migrations/202608140004_sidekick_platform.sql` after the
existing migrations. The migration keeps direct table access revoked and
exposes only service-role RPCs for workspace, message, run, tool-call audit and
action-preview writes.
writes. The Pages Function uses `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or the
legacy `SUPABASE_SERVICE_ROLE_KEY`) server-side.

## Cloudflare Pages secrets

Configure these secrets for the deployed Pages project, then retry the
deployment so the Functions isolate receives them:

```text
VIETAPI_API_KEY=sk-...
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
```

`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` remain public browser
configuration. Never put either server secret in a `VITE_*` variable or commit
it to the repository.
