# Sidekick v3 A-Z Completion Plan

## Goal
Complete the remaining Sidekick v3 implementation end-to-end without changing existing engine formulas, snapshots, settings, or renderers.

## Phase 1 — Contract hardening
1. Normalize the Sidekick source files to the authoritative v3 contracts.
2. Remove stale duplicate modules and incompatible aliases.
3. Make validator output typed and enforce schema version, candidate state/status, allowlisted IDs, placeholders, numeric-literal audit, banned claims, calibrated-stat gate, and maximum reason/contradiction limits.
4. Ensure fallback itself satisfies the same safety/content rules and renders all important values from backend facts.

## Phase 2 — Engine integration
1. Build a read-only Sidekick source bundle from the current `FourTabAnalysisSnapshot`, Entry candidates, calibration data, and chart registry.
2. Preserve immutable snapshot/stateVersion checks.
3. Add a repository adapter for the current runtime (in-memory first, deployable KV boundary second).
4. Ensure candidate selection uses Best Reachable for Long/Short, Nearest for nearest questions, and Global Strongest only for explicit global questions.
5. Keep live ticks, zoom, pan, hover, resize, tab changes, and layer changes out of the AI refresh path.

## Phase 3 — Provider/server route
1. Add a Netlify function for `POST /api/sidekick/analyze` using the existing Netlify function conventions.
2. Read `VIETAPI_API_KEY` only from server environment; never bundle it into frontend code.
3. Add request validation, locale/task validation, 500-character question limit, auth hook, rate limiting, CORS/no-store headers, timeout handling, and provider capability fallback when JSON mode is unsupported.
4. Construct the Sidekick service with repository, provider, cache, and cost ledger dependencies.
5. Reject stale responses before returning them.

## Phase 4 — UI narrative integration
1. Extend `SidekickPanel` from Engine Facts-only to asynchronous API analysis.
2. Show facts immediately, then render validated Kimi narrative or deterministic fallback.
3. Add custom question input with loading/error/stale states.
4. Dispatch chart operations through the existing non-invasive presentation bridge.
5. Preserve text-only mode and mobile/desktop operation budgets.
6. Do not expose or persist provider credentials in React state/localStorage.

## Phase 5 — Alert and lifecycle integration
1. Keep action alerts restricted to `REACTION_CONFIRMED` transitions.
2. Update Engine Facts on live state transitions without calling AI.
3. Trigger AI only from quick actions, custom questions, closed-candle snapshot transitions, and approved explanation refreshes.
4. Include snapshot/task/candidate/question/locale/model/prompt/schema versions in cache keys.

## Phase 6 — Tests and acceptance mapping
Add focused tests for:
- source bundle provenance and read-only boundaries;
- candidate selection and terminal-state exclusion;
- state/status mapping and disclaimers;
- placeholder and numeric-literal rejection;
- unknown evidence/zone/object rejection;
- one repair then fallback;
- provider capability fallback and API-key boundary;
- stale response rejection;
- cache invalidation/versioning;
- live-tick no-AI behavior;
- confirmed-only alerts;
- UI facts-first and chart budget behavior;
- Netlify route auth/rate-limit/request validation.

## Phase 7 — Verification and delivery
1. Run focused Sidekick tests.
2. Run the full Vitest suite.
3. Run Vite production build.
4. Run a targeted TypeScript check for all Sidekick and changed UI/server files; separately report pre-existing unrelated strict errors.
5. Review diff for accidental engine/config/renderer changes and secret leakage.
6. Add/update the Sidekick v3 specification/source documentation and traceability table.
7. Summarize completed acceptance criteria, known limitations, and deployment environment variables.
