# PTKT-andly implementation audit

## Completion update — 2026-08-13

The production runtime is the Vite application at `src/main.tsx` → `src/App.tsx` → `src/pages/TradingDashboard.tsx`. This review covered the live market-data boundary, analysis/snapshot orchestration, Pivot, Four Tab/Sidekick, paper Futures, browser acceptance, PWA and Cloudflare Sidekick functions.

## Fixed in this review

### Market-data integrity and reliability

- REST and WebSocket klines now reject rows whose duration/alignment does not match the requested interval. The REST parser also applies a 2-second close safety margin, while explicit final WebSocket events remain authoritative.
- Proxy failover now occurs only for proxy/network/timeout failures, then uses a bounded 60-second cooldown. A transient 429 or malformed response no longer permanently bypasses the proxy.
- Missed live-candle history is backfilled across the complete missed range with the paged historical endpoint, replacing the old fixed three-candle repair.
- The dashboard coalesces concurrent kline requests by `symbol + interval`, caches a short closed-only page, and uses an adaptive 2–30-second degraded-feed cadence with hidden-tab throttling instead of 500ms REST hammering.
- Explicit retries and UTC daily rollover bypass that short cache. At rollover, daily data is read once immediately and once after the REST close-safety window, so a just-closed Daily bar cannot leave the next day’s Pivot stale.
- All ticker/kline consumers now use Binance’s routed `/market` WebSocket endpoint. The retired un-routed `/ws` path is no longer used, and raw/combined URL construction has regression coverage.

### Pivot, engine and scenario invariants

- The current UTC-day Pivot is derived only from the immediately preceding completed Daily candle; a forming Daily candle cannot repaint it. The period is held in rollover-aware React state rather than an incidental `Date.now()` memo value.
- A primary/confirmed scenario now requires the common actionability invariant: `checkpoint + target X + invalidation`. Routes without a target cannot create a confirmed alert.
- Same-cutoff provider revisions replace prior engine snapshots by publication order, avoiding a lexical snapshot-id tie break that could restore stale analysis.
- MTF context stores successful-fetch timestamps. Context older than the freshness budget is reported missing instead of being presented as full coverage.

### Trendline / SpiderTrend integrity

- The production Auto Trendline snapshot is now native-only: Pivot, Ichimoku, Fib and presentation score thresholds are composed after the worker result, so they cannot change candidate generation, ranking or snapshot identity.
- Island detection now recognizes only a genuine non-overlapping range gap against pre-gap ATR. Ordinary volatile candles with overlapping ranges no longer split valid trendline segments.
- A violation is counted once per close-crossing event rather than once for every later candle that remains on the wrong side of a line.
- Removing external confluence from native scoring no longer leaves an unused 10% weight: the immutable native score is normalized back to a real 0–100 scale.
- Most Relevant is selected from the ranked unfiltered universe before proximity dismisses it; a lower-ranked nearby line cannot silently replace a top-percent line. The user-facing score control remains presentation-only.
- Unconfirmed two-anchor lines remain visible candidates when requested, but cannot become Four Tab/Fib evidence, a reaction level, or a signal target. Expanded-universe chart lines are now correctly marked as supplementary.
- Live rendering calculates near-touch from the actual extended endpoint, while preserving closed-candle-only engine geometry. Four Tab emphasis binds to the original rendered line rather than creating a duplicate overlay.
- The research `spidertrend-auto-trendline/v2` branch now uses the same selected Wick/Body bar values for construction and interaction accounting.

### UI, Sidekick and Futures demo correctness

- Delayed Sidekick responses are cancelled/ignored when the live projection changes, not only when the route or market changes.
- Calibration summaries update as soon as a new report is saved.
- The Futures paper engine is mounted above the tab boundary, so TP/SL and pending-order processing continues while the user navigates away from the Futures tab. Account mutations use a serialized current-account reference to avoid batched-update losses.
- The paper account is explicitly USDT-only; unsupported quote assets such as USDC cannot be submitted against a misleading USDT balance. Header quote labels follow the selected contract.
- Non-selected paper markets share one Binance combined WebSocket. REST is a delayed fallback only while that stream is incomplete or disconnected, and thereafter only for an individually stale member; late REST responses cannot overwrite newer stream ticks. The paper account is capped at 12 active symbols.
- Sidekick’s Cloudflare wrapper assigns a stable anonymous endpoint bucket when `cf-connecting-ip` is absent, rather than silently skipping the local rate limit.
- An optional, strongly consistent Durable Object limiter is wired into Pages Functions. When `SIDEKICK_RATE_LIMITER` is bound, it runs before request-body/provider work and fails closed if unavailable; the separate Worker and binding runbook are committed under `workers/sidekick-rate-limit/`.

### Test and delivery hygiene

- Browser fixtures stub exchange info, ticker, funding, OI, Long/Short, klines and Futures WebSocket traffic. Acceptance tests therefore do not depend on live Binance.
- The two no-assertion Playwright probes are excluded from acceptance execution.
- `npm run verify` includes lint, all unit/integration tests, production build/typecheck and Playwright acceptance.
- Production PWA registration is active, local development unregisters old workers, and PWA branding is SpiderTrade.

## Verification

- `npm test` — pass: **121 test files / 680 tests**.
- `npm run lint` and `npm run build` — pass (including TypeScript and Vite production build).
- Final routed-WebSocket/demo regression set — **42 tests** pass.
- Playwright — **22 project cases: 20 passed, 2 expected project-specific skips**; its last-run status is `passed`.
- `npm audit --omit=dev` — **0 vulnerabilities**.

## Deployment/architecture follow-up

- The Durable Object limiter is implemented but not deployed or bound by this review, because that requires the target Cloudflare account. Follow `workers/sidekick-rate-limit/README.md` before relying on it in production.
- The Durable Object enforces a strongly consistent per-client window. Add Cloudflare WAF/rate rules or a separate aggregate spend cap if a distributed bot/global-budget limit is required.
- Stale lower/higher MTF context is downgraded to missing. If the product policy requires every actionable route to have fresh MTF confirmation, make incomplete MTF coverage an explicit `NO_TRADE` gate rather than a low-confidence route.
- Add coverage thresholds for API parsing and live market hooks once CI configuration is introduced; the repository currently has strong targeted regression tests but no enforced percentage threshold.
- The live dashboard intentionally runs `SpidertrendAutoTrendlineEngine` via `runtime/worker.ts`, not the research-only `spidertrend-auto-trendline/v2` profile. The v2 profile itself declares unresolved vendor policies and has `strictEvidenceMode: false`; do not market the current implementation as an exact TrendSpider clone. Before adopting v2 as canonical, add a versioned adapter, fixture/replay parity corpus, and evidence-backed decisions for its unresolved ranking, tolerance and cap policies.

## Deliberately retained compatibility code

The legacy Ichimoku tree, synthetic demo fixtures and legacy migration shims remain isolated compatibility modules. They are tested but are not the canonical production analysis path. Remove them only after their external consumers are confirmed absent.
