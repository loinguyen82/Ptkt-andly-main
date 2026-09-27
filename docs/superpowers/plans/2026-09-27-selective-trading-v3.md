# Selective Trading V3 — High-Precision PTKT Implementation Plan

> **For agentic workers:** implement task-by-task. Keep each task independently testable and preserve the current Four-Tab contracts unless the task explicitly extends them.

**Goal:** Upgrade PTKT from heuristic Four-Tab confidence labels into a causal, Binance-Futures-aware selective trading system that trades only high-quality setups and returns `NO_TRADE` when evidence, calibration, or route quality is insufficient.

**Architecture:** Keep the current closed-candle Four-Tab pipeline as the price-structure owner. Add derivatives/order-flow evidence as a separate engine family, introduce an explicit selective-trade gate, replace hard-coded label-to-probability mapping with out-of-sample calibrated probabilities, and make strategy evaluation replay the actual checkpoint → target/invalidation route with costs.

**Tech Stack:** Vite 6, React 18, TypeScript, Vitest, Playwright, Binance Futures market data, existing Four-Tab/replay/calibration/strategy modules.

## Non-goals

- Do not claim or engineer toward guaranteed 100% win rate.
- Do not add live Binance order execution.
- Do not use forming candles to confirm setup state.
- Do not introduce look-ahead, future-aware pivots, retrospective indicator repaint, or train/test leakage.
- Do not tune thresholds from one historical screenshot or one market episode.
- Do not replace the existing structure/Fib/Pivot/Trendline/Ichimoku engines when an additive evidence/gating layer is sufficient.

## Global invariants

- Binance Futures remains the canonical market-data family.
- Symbol, timeframe, source, cutoff, tick size and snapshot provenance remain explicit.
- Closed-candle-only analysis is preserved.
- A stale/missing derivatives source is never presented as fresh evidence.
- Correlated evidence from one source family must not be counted as multiple independent confirmations.
- `NO_TRADE` is a normal successful result, not an error/fallback.
- Calibration and threshold selection use only pre-cutoff/train data; evaluation uses unseen OOS data.
- Real trade evaluation includes fees and configurable slippage; funding is included when holding-period data is available.
- Any ambiguous intrabar TP/SL ordering remains `AMBIGUOUS_INTRABAR_ORDER` unless lower-timeframe evidence resolves it.

---

## Phase 0 — Freeze baseline and add observability

### Task 0.1: Baseline contract tests

**Files**
- Test: `src/integration/orchestrator-v2.selective-baseline.test.ts`
- Test: `src/calibration/walk-forward.selective-baseline.test.ts`
- Test: `src/features/strategy/strategyTester.route-baseline.test.ts`

**Acceptance**
- [ ] Prove forming candles cannot confirm scenarios.
- [ ] Prove incomplete MTF coverage produces `NO_TRADE`.
- [ ] Prove existing route geometry requires checkpoint + target X + invalidation.
- [ ] Prove current walk-forward rejects provenance mismatch/look-ahead.
- [ ] Prove current strategy tester executes at next-bar open and accounts for fee/slippage.
- [ ] Record baseline test counts and representative BTCUSDT/ETHUSDT fixtures before behavior changes.

### Task 0.2: Add decision diagnostics contract

**Files**
- Modify: `src/integration/four-tab-snapshot-v2.ts`
- Modify: `src/integration/orchestrator-v2.ts`
- Test: `src/integration/orchestrator-v2.test.ts`

**Interfaces**
Add an optional diagnostic block that can explain why a setup is accepted or abstained without changing the existing chart route contract.

Suggested shape:

```ts
interface SelectiveDecisionDiagnostics {
  status: "UNASSESSED" | "ACCEPT" | "ABSTAIN";
  reasons: readonly string[];
  requiredEvidencePassed?: boolean;
  calibrationPassed?: boolean;
  routeQualityPassed?: boolean;
}
```

**Acceptance**
- [ ] Existing snapshots remain valid when diagnostics are absent.
- [ ] Snapshot identity includes diagnostics inputs only when they materially affect the decision.
- [ ] No UI behavior changes in this task.

---

## Phase 1 — Binance derivatives/order-flow data owner

### Task 1.1: Add typed historical derivatives adapters

**Files**
- Modify: `src/api/binanceFutures.ts`
- Test: `src/api/binanceFutures.derivatives.test.ts`

**Add typed fetchers for**
- Open-interest statistics history.
- Global account Long/Short history.
- Top-trader account/position Long/Short history where supported.
- Taker buy/sell volume history.
- Funding-rate history.
- Premium/index/basis inputs already exposed by Binance Futures.

**Rules**
- [ ] Validate timestamps, sort order, finite numeric values and symbol identity.
- [ ] Reject malformed rows instead of silently coercing them.
- [ ] Bound limits and periods to provider-supported values.
- [ ] Preserve raw source timestamps.
- [ ] No Spot fallback.
- [ ] No browser/provider secret required for public market data.

### Task 1.2: Add derivatives market-series state

**Files**
- Create: `src/features/market/derivatives-data-store.ts`
- Create: `src/features/market/derivatives-data-store.test.ts`
- Modify only the owning market hook(s) required to populate it.

**Contract**
Store versioned observations by:
`symbol + metric + period + source cutoff`.

**Acceptance**
- [ ] Symbol/timeframe switch synchronously hides stale prior-market data.
- [ ] Late responses cannot overwrite newer generations.
- [ ] Freshness is explicit.
- [ ] Missing/partial data remains missing/partial.

---

## Phase 2 — Derivatives Context Engine

### Task 2.1: Implement deterministic derivatives features

**Files**
- Create: `src/engines/derivatives-context.ts`
- Create: `src/engines/derivatives-context.test.ts`

**Inputs**
Closed primary candles plus time-aligned derivatives observations available at or before the Four-Tab cutoff.

**Features**
- `priceReturn`
- `openInterestDelta`
- `openInterestDeltaPct`
- rolling OI z-score/percentile
- taker buy/sell ratio and normalized imbalance
- funding level and rolling percentile
- global Long/Short level and change
- top-trader positioning divergence when available
- premium/basis state

**Derived state**
- `LONG_BUILDUP`
- `SHORT_BUILDUP`
- `SHORT_COVERING`
- `LONG_LIQUIDATION_OR_EXIT`
- `MIXED`
- `UNAVAILABLE`

**Rules**
- [ ] Use only observations whose timestamp is <= analysis cutoff.
- [ ] Do not infer bullish/bearish direction from OI alone.
- [ ] Missing one optional source lowers coverage; it must not fabricate neutral evidence.
- [ ] Thresholds use configurable normalization/percentiles, not one-off magic values.

### Task 2.2: Emit independent evidence

**Files**
- Modify: `src/integration/four-tab-snapshot-v2.ts`
- Modify: `src/integration/orchestrator-v2.ts`
- Test: `src/integration/orchestrator-derivatives.test.ts`

**Evidence families**
Add:
- `DERIVATIVES_POSITIONING`
- `ORDER_FLOW`

**Acceptance**
- [ ] One metric family contributes at most one independence key per cutoff unless sources are genuinely independent.
- [ ] Derivatives evidence is additive; it cannot rewrite structural levels.
- [ ] Missing derivatives data cannot make a route stronger.
- [ ] Snapshot provenance includes the derivatives engine snapshot ID.

---

## Phase 3 — Selective Trade Gate

### Task 3.1: Implement explicit abstention policy

**Files**
- Create: `src/integration/selective-trade-policy.ts`
- Create: `src/integration/selective-trade-policy.test.ts`
- Modify: `src/integration/orchestrator-v2.ts`

**Policy input**
- route geometry/actionability
- scenario lifecycle
- MTF coverage/counter-trend
- checkpoint independent-source count
- participation/breakout quality
- derivatives state/coverage
- calibrated probability gate result
- expected reward/risk geometry

**Policy output**
```ts
type SelectiveTradeDecision =
  | { status: "ACCEPT"; reasons: readonly string[] }
  | { status: "ABSTAIN"; reasons: readonly string[] };
```

**Initial conservative policy**
- [ ] Route actionable.
- [ ] Lower and higher MTF present.
- [ ] Not counter-trend.
- [ ] Scenario must reach `REACTION_CONFIRMED` for the high-precision preset.
- [ ] Checkpoint has configurable minimum independent source count.
- [ ] No `LOW`/unavailable breakout/participation state when that source is enabled.
- [ ] Derivatives coverage meets minimum policy.
- [ ] Calibrated probability gate passes.
- [ ] Reward/risk is finite and above configured minimum.
- [ ] Any failed required condition returns `ABSTAIN`/`NO_TRADE` with a reason.

### Task 3.2: Preserve current default behavior behind a versioned policy

**Files**
- Modify: `src/analysis-settings/*` only where needed.
- Modify: `src/integration/orchestrator-v2.ts`
- Test: settings + orchestrator regression tests.

**Modes**
- `LEGACY_ANALYSIS`: current behavior, no calibrated trade acceptance.
- `SELECTIVE_V3`: new strict gate.

**Acceptance**
- [ ] Migration is opt-in until OOS validation is complete.
- [ ] Existing users do not silently receive a materially different trading policy.
- [ ] Policy version participates in snapshot identity.

---

## Phase 4 — Replace hard-coded confidence probabilities

### Task 4.1: Separate UI confidence label from probability

**Files**
- Modify: `src/calibration/walk-forward.ts`
- Modify: `src/integration/four-tab-snapshot-v2.ts` only if an additive probability field is required.
- Test: `src/calibration/walk-forward.test.ts`

**Remove from predictive use**
```ts
Cao -> 0.80
Khá -> 0.65
Trung bình -> 0.50
Thấp -> 0.35
```

UI labels may remain descriptive, but they must not be treated as learned probabilities.

**Acceptance**
- [ ] Walk-forward probability comes from a calibration model/report trained only on prior windows.
- [ ] No report/model => probability unavailable => selective gate abstains.
- [ ] Existing descriptive confidence remains display-safe.

### Task 4.2: Add calibration model

**Files**
- Create: `src/calibration/probability-calibrator.ts`
- Create: `src/calibration/probability-calibrator.test.ts`
- Modify: `src/calibration/confidence-calibration.ts`

**Initial implementation**
Use a deterministic monotonic calibration approach appropriate for the available sample size. Keep the implementation dependency-free unless a justified library is required.

**Segment key**
`symbol × timeframe × regime × engineVersion × policyVersion`.

**Outputs**
- calibrated `pWin`
- confidence interval/lower confidence bound
- sample count
- reliability error
- Brier score
- observed hit rate
- calibration version

**Acceptance**
- [ ] Calibration training uses only pre-test observations.
- [ ] Insufficient samples return unavailable, not optimistic defaults.
- [ ] Calibration is deterministic for identical data/config.
- [ ] Report detects inconsistent/invalid probability data.

### Task 4.3: Gate on lower confidence bound

**Files**
- Modify: `src/calibration/confidence-calibration.ts`
- Modify: `src/integration/selective-trade-policy.ts`
- Tests near both owners.

**Acceptance**
- [ ] Selective policy can require `pWinLowerBound >= threshold`.
- [ ] Mean probability alone cannot pass a strict gate when uncertainty is wide.
- [ ] Threshold is configuration, not a hidden constant.

---

## Phase 5 — Route-aware execution replay

### Task 5.1: Create route trade replay

**Files**
- Create: `src/replay/route-trade-replay.ts`
- Create: `src/replay/route-trade-replay.test.ts`
- Reuse: `src/replay/replay-runner.ts`

**Contract**
Given a confirmed scenario:
- signal cutoff
- direction
- executable entry rule
- target X
- invalidation
- lower-timeframe replay bars
- fee/slippage/funding config

return:
- `TARGET_X`
- `INVALIDATED`
- `EXPIRED`
- `AMBIGUOUS_INTRABAR_ORDER`
- realized gross/net return
- MFE/MAE
- bars/time held
- cost breakdown

**Acceptance**
- [ ] Entry cannot occur before signal cutoff.
- [ ] Use next executable price after signal.
- [ ] If TP and SL are hit in the same replay candle and event order is unknowable, result remains ambiguous.
- [ ] Lower-timeframe data may resolve ambiguity only when causally after the signal.
- [ ] Fees/slippage always reduce performance in the adverse direction.
- [ ] Funding applies only to intervals actually held.

### Task 5.2: Add route mode to Strategy Tester

**Files**
- Modify: `src/features/strategy/strategyTester.ts`
- Test: `src/features/strategy/strategyTester.route.test.ts`
- Modify: `src/features/strategy/strategyTesterPresets.ts`

**Modes**
Keep legacy script-exit mode and add route-outcome mode instead of replacing the existing tester.

**Acceptance**
- [ ] High-precision preset enters only accepted Selective V3 scenarios.
- [ ] Route-mode trades use scenario target/invalidation, not opposite-signal exit.
- [ ] Legacy tests remain green.

---

## Phase 6 — Performance and anti-overfit metrics

### Task 6.1: Extend tester metrics

**Files**
- Modify: `src/features/strategy/strategyTester.ts` or create a focused metrics module if complexity warrants.
- Tests near owner.

**Add**
- profit factor
- expectancy per trade
- average win/loss
- payoff ratio
- maximum drawdown
- trade coverage / accepted-signal coverage
- ambiguous/unresolved rates
- longest losing streak
- optional Sharpe-like return metric where sampling assumptions are explicit

**Acceptance**
- [ ] Zero-loss/zero-win edge cases are represented without NaN.
- [ ] Metrics are calculated from net returns after configured costs.
- [ ] Win rate is never the sole pass condition.

### Task 6.2: Add OOS readiness gate

**Files**
- Create: `src/calibration/selective-readiness.ts`
- Create: `src/calibration/selective-readiness.test.ts`

**Suggested configurable requirements**
- minimum resolved OOS trades
- positive net expectancy
- minimum profit factor
- maximum drawdown
- maximum calibration error
- maximum confidence-interval width
- zero look-ahead violations
- zero unverified provenance
- minimum regime/month diversity
- maximum ambiguous outcome share

**Acceptance**
- [ ] A 100% win-rate sample with too few trades fails readiness.
- [ ] High win rate with negative expectancy fails readiness.
- [ ] Good aggregate results that collapse in one required regime can be flagged/failed according to policy.

---

## Phase 7 — Risk/coverage research

### Task 7.1: Build threshold sweep

**Files**
- Create: `src/calibration/selective-threshold-sweep.ts`
- Create: `src/calibration/selective-threshold-sweep.test.ts`

Evaluate candidate acceptance thresholds using train/validation data only:
- calibrated probability lower bound
- independent evidence count
- minimum R:R
- derivatives alignment strength
- reaction-confirmed requirement

Return a risk/coverage curve:
- threshold/config
- trades accepted
- coverage
- OOS win rate
- CI
- expectancy
- profit factor
- drawdown

**Acceptance**
- [ ] Final holdout is never used to choose the threshold.
- [ ] Report clearly separates selection set from final holdout.
- [ ] Stable plateau is preferred over a single lucky maximum.

### Task 7.2: Multi-segment holdout

**Segments**
At minimum validate separately by:
- BTCUSDT / ETHUSDT
- primary supported timeframes
- TREND / RANGE / HIGH_VOL regimes
- multiple non-overlapping calendar blocks

**Acceptance**
- [ ] No single symbol/time period is sufficient for release.
- [ ] Report worst segment alongside aggregate.
- [ ] Any "high precision" claim states sample count, period, venue, timeframe, costs and holdout status.

---

## Phase 8 — UI and diagnostics

### Task 8.1: Explain ACCEPT vs NO_TRADE

**Files**
- Modify: Four-Tab diagnostics/panel components only after engine contracts are stable.
- Tests: component tests + targeted Playwright case.

Display:
- `ACCEPT` / `NO_TRADE`
- calibrated probability range when valid
- evidence coverage
- top abstention reasons
- route R:R
- derivatives alignment state
- calibration sample count/readiness

**Rules**
- [ ] Never display 100% certainty.
- [ ] Missing calibration displays "chưa đủ dữ liệu", not 0% or a fabricated score.
- [ ] No stale metrics across symbol/timeframe changes.

---

## Phase 9 — Verification and rollout

### Focused verification ladder

For every task:
1. Write/adjust failing owner test.
2. Implement smallest owner-layer change.
3. Run focused Vitest file(s).
4. Run relevant integration/replay/calibration tests.
5. Run strict runtime typecheck when shared runtime types change.

Before merge of each phase:
- [ ] `npm run lint`
- [ ] `npm run typecheck:strict-runtime`
- [ ] `npm test`
- [ ] `npm run build`

Before production enablement:
- [ ] `npm run verify`
- [ ] Final untouched holdout report generated.
- [ ] Selective V3 remains disabled if readiness gate fails.
- [ ] Cloudflare production smoke test verifies market-data freshness, Four-Tab snapshot, Selective decision, Sidekick context and Futures Demo are not regressed.

## Recommended PR/merge sequence

1. **PR-1:** baseline tests + decision diagnostics.
2. **PR-2:** historical Binance derivatives adapters/store.
3. **PR-3:** derivatives context engine + Four-Tab evidence integration.
4. **PR-4:** Selective Trade Gate + policy versioning.
5. **PR-5:** probability calibrator + lower-bound gate.
6. **PR-6:** route-aware 1m replay + Strategy Tester route mode.
7. **PR-7:** performance/readiness metrics.
8. **PR-8:** threshold sweep + multi-segment holdout tooling.
9. **PR-9:** UI diagnostics.
10. **PR-10:** production enablement only if OOS readiness passes.

## Release gate

Selective V3 may be enabled by default only when all of the following are true:

- zero known look-ahead violations;
- zero unverified training provenance in accepted OOS samples;
- minimum configured OOS sample count is met;
- calibration reliability and interval-width limits pass;
- net expectancy after costs is positive;
- profit factor and drawdown limits pass;
- no required symbol/timeframe/regime segment violates the configured floor;
- final holdout was not used for threshold selection;
- broad verification suite passes.

If the release gate fails, keep Selective V3 available only as research/diagnostic mode and do not weaken the gate to make the result pass.
