# Trendline V2 Runtime Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Trendline V2 the primary trendline source across the application with a safe, labeled V1 fallback.

**Architecture:** A V2 facade consumes closed Binance candles and returns the existing `EngineOutput` contract through a deterministic adapter. Worker and synchronous execution share the facade; V1 runs only for V2 exception/timeout, while valid V2 emptiness remains empty.

**Tech Stack:** Vite 6, React 18, TypeScript, Vitest, Web Worker, Binance Futures candles, existing `EngineOutput` and Four Tab contracts.

**Spec:** `docs/superpowers/specs/2026-08-15-trendline-v2-design.md`

## Global Constraints

- Only finalized candles enter Trendline V2; forming candles are presentation-only.
- All projected prices must be finite and greater than zero.
- V2 quality lists must be rank ordered before UI slicing.
- A valid empty V2 snapshot must not silently fall back to V1.
- V1 fallback must be labeled in diagnostics and never mixed with V2 routes.
- Existing UI consumers continue to receive `EngineOutput`.
- High-risk broker actions remain unchanged and are never triggered by trendline migration.

### Task 1: V2 legacy-output adapter

**Files:**
- Create: `src/spidertrend-auto-trendline/v2/legacy-output-adapter.ts`
- Modify: `src/spidertrend-auto-trendline/v2/index.ts`
- Test: `src/spidertrend-auto-trendline/v2/legacy-output-adapter.test.ts`

**Interfaces:**
- Produces `analyzeTrendlinesV2Compat(args): EngineOutput` where `args` contains symbol, timeframe, tickSize, closed Binance-derived V2 candles, drawingInput, and optional timeout deadline.
- Maps V2 `TrendlineSnapshot` to `EngineOutput` without changing UI consumers.

- [ ] Write failing tests for side mapping, linear projection, anchor metadata, score direction, quality membership/order, WICK/BODY, feature mapping, and invalid projection rejection.
- [ ] Run `npm test -- --run src/spidertrend-auto-trendline/v2/legacy-output-adapter.test.ts` and observe the expected missing-adapter failures.
- [ ] Implement the adapter with deterministic snapshot identity, tick-aware profile, rank-normalized 0–100 score, finite positive projection checks, and explicit empty readiness diagnostics.
- [ ] Run the focused adapter test until all cases pass.

### Task 2: Shared V2-first analysis facade and worker protocol

**Files:**
- Create: `src/features/analysis/trendlineRuntime.ts`
- Modify: `src/features/analysis/trendlineWorkerAnalysis.ts`
- Modify: `src/features/analysis/useTrendlineAnalysis.ts`
- Modify: `src/spidertrend-auto-trendline/runtime/worker-protocol.ts`
- Modify: `src/spidertrend-auto-trendline/runtime/worker.ts`
- Modify: `src/spidertrend-auto-trendline/runtime/controller.ts`
- Test: `src/features/analysis/trendlineRuntime.test.ts`
- Test: `src/features/analysis/useTrendlineAnalysis.test.tsx`

**Interfaces:**
- `analyzeTrendlineRuntime(request): EngineOutput` runs V2 first and V1 only on V2 exception/timeout.
- Worker `ANALYZE` accepts additive `engine: "V2_PRIMARY"`; result keeps `EngineOutput`.

- [ ] Add failing tests for V2 primary, valid-empty no fallback, exception fallback warning, closed-bar fingerprint, and synchronous/worker parity.
- [ ] Run focused runtime tests and confirm they fail before the facade exists.
- [ ] Implement the shared facade, additive worker request, and identical worker/synchronous execution path.
- [ ] Run runtime and worker lifecycle tests.

### Task 3: Route/version provenance and downstream consumers

**Files:**
- Modify: `src/integration/orchestrator-v2.ts`
- Modify: `src/integration/four-tab-snapshot-v2.ts`
- Modify: `src/features/scanner/marketScanner.ts`
- Modify: `src/features/analysis/timeframeReactionEngine.ts`
- Modify: `src/pages/TradingDashboard.tsx`
- Test: `src/integration/orchestration-completion.test.ts`
- Test: `src/features/scanner/marketScanner.test.ts`
- Test: `src/features/analysis/timeframeReactionEngine.test.ts`

**Interfaces:**
- Route identity includes trendline engine version/snapshot identity.
- Scanner and MTF callers use the same facade and preserve long/short classification.

- [ ] Add failing tests for route reset on V1→V2, V2 evidence provenance, scanner/MTF facade usage, and stale symbol/timeframe rejection.
- [ ] Run focused integration tests and confirm failures.
- [ ] Implement versioned route identity and replace direct V1 construction in scanner/MTF with the shared facade.
- [ ] Run integration/scanner/MTF tests.

### Task 4: UI provenance and operational guardrails

**Files:**
- Modify: `src/components/CandlestickChart.tsx`
- Modify: `src/components/TrendlineSettingsPanel.tsx`
- Modify: `src/features/analysis/trendlineView.ts`
- Test: `src/components/TrendlineSettingsPanel.test.tsx`
- Test: `src/components/trendline-presentation.test.ts`

**Interfaces:**
- UI may display `Trendline V2` or `V1 fallback` from diagnostics; it must not label fallback as V2.
- Pending/invalid V2 output renders no stale lines or entries.

- [ ] Add failing tests for provenance badge, no stale line while pending, and no invalid price entry.
- [ ] Run UI tests and observe the expected failures.
- [ ] Implement the smallest badge/status and presentation guards without changing chart layout.
- [ ] Run focused UI tests.

### Task 5: Verification and deployment

**Files:**
- Modify only files required by earlier tasks.

- [ ] Run `npm test` and verify zero failures.
- [ ] Run `npm run lint` and verify zero errors.
- [ ] Run `npm run build` and verify exit code 0.
- [ ] Deploy with `npx wrangler pages deploy dist --project-name ptkt-andly --branch production`.
- [ ] Smoke-test the production chart for V2 badge, valid empty state, fallback state, and symbol/timeframe changes.
