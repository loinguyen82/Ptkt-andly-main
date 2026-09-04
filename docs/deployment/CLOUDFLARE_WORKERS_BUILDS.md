# Cloudflare Workers Builds deployment

`Ptkt-andly-main` deploys production from Cloudflare Workers Builds with Git integration. GitHub Actions is not the automatic production deploy authority.

## Cloudflare project

- Worker name: `ptkt-andly-git`
- Git repository: `loinguyen82/Ptkt-andly-main`
- Production branch: `main`
- Root directory: repository root
- Node: `22.16.0` from `.node-version`
- Build command: `npm run verify:cloudflare`
- Deploy command: `npm run deploy:worker`

The legacy Pages Direct Upload project `ptkt-andly` remains available only as a manual rollback while migration is being verified.

## Why the Worker bundle is generated

The application historically used Cloudflare Pages Functions under repository-root `functions/`. Workers Builds deploys with `wrangler deploy`, which requires a Worker entry point when server code is present.

The build therefore runs:

```bash
npx --yes wrangler@4 pages functions build --outdir=./.cloudflare/worker
```

This is Cloudflare's supported migration path for a Pages `functions/` directory: it compiles the existing file-based routes into one Worker script without rewriting each endpoint by hand.

`wrangler.jsonc` points `main` at `.cloudflare/worker/index.js` and serves Vite assets from `dist`.

The Pages Functions compiler defaults its unmatched-route fallback service to `ASSETS`, so `wrangler.jsonc` must also configure `assets.binding: "ASSETS"`. This lets the generated Worker delegate to the same static-asset collection when no Function route handles the request.

## Routing invariant

Worker-first routes:

- `/api/*`
- `/binance-api/*`
- `/binance-futures-api/*`

All other frontend paths use Workers Static Assets with `not_found_handling: "single-page-application"`.

Do not remove a server route from `assets.run_worker_first` unless that route is intentionally becoming a static/browser route. Otherwise an API request can fall through to the SPA shell instead of reaching server code.

Do not remove the `ASSETS` binding while the generated Pages Functions Worker uses the compiler's default fallback service. A successful upload alone would not prove that unmatched-route fallback works at runtime.

## Build gate

`npm run verify:cloudflare` runs:

1. ESLint.
2. Strict runtime TypeScript checking.
3. Vitest unit/integration tests.
4. Production typecheck + Vite build into `dist`.
5. Pages Functions compilation into `.cloudflare/worker/index.js`.

`npm run deploy:worker` then runs `wrangler deploy` against the already-produced frontend and Worker artifacts.

Playwright E2E and `npm audit` remain available through the manual GitHub `Manual Verify` workflow for higher-risk releases. They are intentionally not required on every Cloudflare build because browser installation is expensive and registry audit availability is an external dependency.

## Variables, secrets and bindings

Copy the production configuration required by the legacy deployment into the Worker before production cutover.

Client build variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Runtime Worker variables/secrets:

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY` or legacy `SUPABASE_SERVICE_ROLE_KEY` only where still required
- `VIETAPI_API_KEY`
- optional `NEWS_TRANSLATION_MODEL`

Never put a Supabase secret/service-role key or provider secret into a `VITE_*` variable.

The Worker static-assets binding named `ASSETS` is declared in `wrangler.jsonc`; it is not a secret and should not be recreated manually in the dashboard.

If Sidekick uses the global Durable Object rate limiter, deploy it first and recreate the required binding on `ptkt-andly-git`. Also copy any KV, D1, R2, service bindings, compatibility flags or other runtime bindings used in production. Git source does not automatically recreate dashboard-only bindings.

## Production smoke checks

Do not consider migration complete merely because `wrangler deploy` succeeds. Verify at minimum:

- frontend HTML loads;
- `/manifest.json` returns the manifest;
- `/api/market-news?symbol=BTC` returns JSON rather than the SPA HTML;
- `/binance-api/...` and `/binance-futures-api/...` reach their proxy handlers;
- Sidekick endpoints work when their provider key is configured;
- authenticated Futures Demo / engine snapshot routes work when Supabase server secrets are configured.

For the frontend, confirm the deployed HTML references the hashed JS asset created by the same build.

## Cloudflare dashboard setup

Under Workers & Pages → `ptkt-andly-git` → Builds:

- Git branch: `main`
- Build command: `npm run verify:cloudflare`
- Deploy command: `npm run deploy:worker`
- Root directory: `/`

Disable unnecessary preview branch builds if build cost is a concern.

## Rollback

`.github/workflows/deploy-pages.yml` is manual-only and still targets the legacy Pages project `ptkt-andly`. Keep it until the Worker deployment has passed production smoke testing and has remained stable through an explicit rollback window.

Do not restore automatic GitHub deployment after Workers Builds becomes canonical, because that would create two independent deployment authorities for the same codebase.

## References

- Cloudflare Pages-to-Workers migration: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
- Workers Static Assets: https://developers.cloudflare.com/workers/static-assets/
- Wrangler configuration: https://developers.cloudflare.com/workers/wrangler/configuration/
