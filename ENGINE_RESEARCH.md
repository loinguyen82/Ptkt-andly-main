# Engine implementation notes

## Active pipeline

```text
Binance validated closed klines
  ├─ daily adapter → Classic Pivot
  ├─ MTF registry → structure context
  ├─ Spidertrend Ichimoku → regime, reactions, targets, confidence
  ├─ Auto Fib → completed structural move → levels
  └─ Auto Trendline worker → ranked projected support/resistance

Core structure + protected engine evidence + volume/liquidity
  → four-tab atomic snapshot
  → compact plan / Sidekick / chart presentation
```

## Important implementation boundaries

- All official analysis consumes closed candles. A forming kline is displayed separately and cannot confirm pivots, sweeps, breakouts or scenarios.
- Tick size comes from the selected Binance contract and is passed through Fib, trendline, confluence and Ichimoku reaction/target logic.
- MTF data carries a symbol/timeframe identity. Old data is hidden synchronously on selection changes and cannot be published under a new market.
- Engine snapshot IDs include the inputs and settings that materially affect output. Atomic runtimes reject stale async generations.
- Trendline confluence uses one projected price per line at the current closed-bar index; historical anchors are not treated as current support/resistance.

## Worker status

Auto Trendline is shipped through `useTrendlineAnalysis` as a Vite module worker. The controller repeatedly PINGs until READY, queues the current request, resolves superseded generations as stale, settles cancel/dispose calls, and fails over safely if worker startup or analysis fails. The production build emits a dedicated worker asset.

## Calibration boundary

Walk-forward windows train only on bars before each test cutoff. Each window rebuilds the four-tab scenario, records its confidence, then replays the next unseen slice. Reports distinguish skipped, unresolved, ambiguous and resolved windows. The readiness gate uses actual prediction/outcome calibration and confidence-interval width; confidence remains a descriptive label in the UI until enough valid OOS samples exist.

## Interpretation

These engines are deterministic technical-analysis heuristics, not predictive guarantees. Fees, slippage, market-specific calibration and broader out-of-sample validation are still required before any signal is used for real trading decisions.
