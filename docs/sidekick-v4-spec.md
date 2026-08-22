# Sidekick v4 contract and traceability

## Scope

Sidekick is a read-only explanation layer over the atomic four-tab analysis snapshot. It may select and explain an existing candidate, render a deterministic price path, and request a Vietnamese narrative from VietAPI. It must not recompute or mutate Fib, Pivot, Trendline, Ichimoku, market-structure, scenario, or chart-layer settings.

## Trust and data boundaries

- The browser sends the current four-tab snapshot. The server validates that snapshot and rebuilds candidates; client-supplied candidates, calibration statistics, and chart allowlists are never trusted.
- Snapshot repositories serialize on publish and deserialize on read. Callers cannot mutate a published bundle or a later reader's copy.
- Every response is bound to `snapshotId`, market fingerprint, projection ID, candidate ID, and candidate state version. Delayed responses are discarded after any relevant identity change.
- Provider output must match schema version 4, all allowlists, deterministic decision/status, projected step ordering, and placeholder-only price/stat references. Invalid output gets one repair attempt, then a deterministic fallback.
- Transient provider errors are not repair-retried and fallbacks are not cached. Successful cache keys include task, selected candidate, sanitized question, viewport, presentation mode, candidate state, market/projection/calibration identities, prompt/validator/cache versions, and provider model.

## Candidate and lifecycle policy

- `BEST_LONG` and `BEST_SHORT` rank reachable candidates on the requested side.
- `NEAREST_ENTRY` ranks by distance; `GLOBAL_STRONGEST` ranks globally; an incoming selected ID cannot override these task semantics.
- Route/explanation/status/custom-question tasks may use the explicitly selected active candidate.
- Failed, expired, cancelled, completed-Y, or price-unavailable candidates are excluded.
- A primary four-tab `CONFIRMED` state maps only to `BREAK_CONFIRMED`. Sidekick uses `REACTION_CONFIRMED` only after the scenario engine confirms the later closed-candle retest reaction.
- Alerts remain transition-only at `REACTION_CONFIRMED`.

## UI and chart policy

- Engine facts and the deterministic path render without AI or a provider key.
- An AI action first calls the same-origin route without a key, allowing server-side `VIETAPI_API_KEY` configuration. If the server is not configured, the UI asks for an optional session key.
- A user key exists only in React memory, is sent only in `X-Sidekick-Provider-Key`, is never written to browser storage, and is rejected over non-HTTPS transport except localhost development.
- Live ticks update facts/path state without starting AI work. Market, projection, task, viewport, and presentation changes abort or invalidate incompatible requests.
- `TEXT_ONLY` emits no chart operations. Mobile and desktop use their separate operation budgets. Unmounting Sidekick clears its chart scope.

## Server and provider policy

- The analyze endpoint accepts only `POST`/`OPTIONS`, validates request shape and body/question/key limits, and emits `no-store` responses.
- CORS is returned only when the request `Origin` exactly matches the deployment origin. Cross-origin resource policy is `same-origin`.
- Edge client identifiers are limited to 12 requests per rolling one-minute window per warm isolate/function instance.
- A request key overrides `VIETAPI_API_KEY` for that request only. Keys are not included in responses, prompts, cache keys, repositories, warnings, or provider error details.
- Provider calls time out after 20 seconds. If VietAPI explicitly rejects `response_format: json_object`, the provider retries once without JSON mode and still applies the full output validator.

## Acceptance traceability

| Contract | Code | Regression evidence |
|---|---|---|
| Facts/path work without AI; stale responses are ignored | `src/components/SidekickPanel.tsx`, `src/sidekick/price-path.ts` | `src/components/SidekickPanel.test.tsx`, `src/sidekick/price-path.test.ts` |
| Session-only optional key and server-key fallback | `src/components/ApiKeyDialog.tsx`, `src/sidekick/provider-key-storage.ts`, `src/sidekick/analyze-handler.ts` | `src/components/SidekickPanel.test.tsx`, `src/sidekick/analyze-handler.test.ts` |
| Same-origin CORS and edge rate bound | `functions/api/sidekick/analyze.ts`, `netlify/functions/sidekick-analyze.ts`, `src/sidekick/analyze-handler.ts` | `functions/api/sidekick/analyze.test.ts`, `src/sidekick/analyze-handler.test.ts` |
| Timeout, JSON-mode fallback, sanitized provider errors | `src/sidekick/provider.ts` | `src/sidekick/provider.test.ts` |
| Ranked task semantics and terminal exclusion | `src/sidekick/candidate-selector.ts` | `src/sidekick/sidekick.test.ts` |
| Immutable repository boundary and versioned successful cache | `src/sidekick/snapshot-repository.ts`, `src/sidekick/cache.ts`, `src/sidekick/service.ts` | `src/sidekick/sidekick-engine.test.ts` |
| Strict placeholders/IDs/state/decision/path validation | `src/sidekick/validator.ts`, `src/sidekick/rendering.ts` | `src/sidekick/sidekick-engine.test.ts` |
| Text-only/budgets/unmount cleanup | `src/sidekick/chart-presentation.ts`, `src/components/SidekickPanel.tsx` | `src/sidekick/sidekick.test.ts`, `src/components/SidekickPanel.test.tsx` |
| Official engine sweep uses validated closed candles | `src/engines/liquidity-pools.ts`, `src/core/types.ts` | `src/engines/liquidity-pools.test.ts` |
| Binance exact-close boundary remains forming | `src/api/binanceFutures.ts` | `src/api/binanceFutures.test.ts` |

## Deployment

Set `VIETAPI_API_KEY` in the Cloudflare Pages or Netlify server environment. A browser-entered key is an optional one-tab override, not a secret-manager replacement. The in-memory edge rate limit is a best-effort per-instance guard; deployments that require a global quota should add a platform rate-limit/KV service in front of the same handler.
