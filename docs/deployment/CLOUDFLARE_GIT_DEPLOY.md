# Cloudflare Pages native Git deployment

`Ptkt-andly-main` uses Cloudflare Pages as its canonical production target. The canonical deployment path is Cloudflare Pages native Git integration, not a GitHub Actions upload.

## Why a new Pages project is required

The legacy `ptkt-andly` project was created as a Direct Upload project and is deployed with Wrangler from GitHub Actions. Cloudflare does not allow a Direct Upload Pages project to be converted to Git integration. The migration therefore uses a second project first, then cuts production traffic over only after verification.

Migration project identity:

- Pages project: `ptkt-andly-git`
- Git repository: `loinguyen82/Ptkt-andly-main`
- Temporary validation production branch: `chore/cloudflare-git-deploy-20260905`
- Final production branch after PR merge: `main`
- Root directory: repository root
- Build system: v3
- Node: `22.16.0` from `.node-version`
- Build command: `npm run verify:cloudflare`
- Build output directory: `dist`

Cloudflare documentation:

- https://developers.cloudflare.com/pages/get-started/git-integration/
- https://developers.cloudflare.com/pages/get-started/direct-upload/
- https://developers.cloudflare.com/pages/functions/get-started/
- https://developers.cloudflare.com/pages/configuration/build-image/

## Build gate

`npm run verify:cloudflare` runs:

1. ESLint.
2. Strict runtime TypeScript checking.
3. Vitest unit/integration tests.
4. Production typecheck + Vite build.

Playwright E2E and `npm audit` intentionally remain in the manual GitHub `Manual Verify` workflow. They are not part of every Cloudflare production build because Playwright browser installation is expensive and registry audit availability is an external dependency. Run the manual workflow for high-risk releases or before a major production cutover.

## Pages Functions

Keep the repository-root `functions/` directory unchanged. Pages Git deployments automatically compile this directory into Pages Functions. Do not move `functions/` into `dist`.

The migration is invalid if the static app deploys but server routes do not. At minimum smoke-test:

- `/manifest.json`
- `/api/market-news?symbol=BTC`
- Sidekick endpoints if `VIETAPI_API_KEY` is configured
- authenticated Futures Demo / engine snapshot endpoints if Supabase server secrets are configured

## Environment variables and secrets

Copy the production configuration from the legacy Pages project into the new `ptkt-andly-git` project before traffic cutover.

Client build variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Pages Functions server secrets/configuration:

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY` only where still required)
- `VIETAPI_API_KEY`
- optional `NEWS_TRANSLATION_MODEL`

Never put a Supabase secret/service-role key or provider secret into a `VITE_*` variable.

If the project uses additional Cloudflare bindings, Durable Objects, KV, D1, R2, service bindings, compatibility flags, or environment variables, copy and verify them explicitly before cutover. Do not assume they migrate with the Git repository.

## Branch controls and cost

Recommended low-toil setup after migration:

- Automatic production deployments: enabled for `main`.
- Preview branch deployments: `None` by default to avoid builds for every feature branch. Enable selected preview branches only when needed.
- GitHub Actions `Manual Verify`: manual only.
- GitHub Actions legacy Pages Direct Upload: manual fallback only.

This keeps normal pushes off GitHub-hosted runners while preserving an explicit rollback/fallback path during migration.

## Cutover procedure

1. Create `ptkt-andly-git` in Cloudflare Pages using **Import an existing Git repository**.
2. Select `loinguyen82/Ptkt-andly-main` and temporarily select `chore/cloudflare-git-deploy-20260905` as the production branch so this migration can be validated before merge.
3. Configure the build settings above.
4. Copy all required Production variables/secrets and bindings from the legacy project.
5. Complete the first deployment and verify its commit SHA is the current migration-branch head.
6. Smoke-test the generated `ptkt-andly-git.pages.dev` deployment, including Pages Functions.
7. Merge PR #132 only after the Cloudflare build and smoke checks are good.
8. In the new Pages project, change the production branch from `chore/cloudflare-git-deploy-20260905` to `main` and verify a `main` deployment is created from the merge commit.
9. If a custom production domain exists, attach it to `ptkt-andly-git` and verify DNS/TLS before removing it from the legacy project where Cloudflare requires that order.
10. Verify the public production hostname serves the expected hashed frontend asset and API routes from the same release.
11. Keep the legacy `ptkt-andly` project and manual fallback workflow until the new deployment has been stable long enough to make rollback unnecessary.
12. Only then retire the old Direct Upload project and its Cloudflare API-token secrets from GitHub if no longer needed.

## `pages.dev` hostname caveat

The legacy project owns `ptkt-andly.pages.dev`; the migration project uses `ptkt-andly-git.pages.dev`. Do not delete or rename the legacy project merely to reclaim the old `pages.dev` name before the new project is verified. If the product relies on the exact `ptkt-andly.pages.dev` hostname rather than a custom domain, plan that hostname switch as a separate production change with an explicit rollback window.

## Rollback during migration

The `.github/workflows/deploy-pages.yml` workflow remains available only through `workflow_dispatch`. It still deploys to the legacy `ptkt-andly` Direct Upload project and smoke-tests `https://ptkt-andly.pages.dev`.

Do not re-enable push-triggered deployment there after Cloudflare Git integration becomes canonical; doing so creates two independent production deploy authorities for the same repository.
