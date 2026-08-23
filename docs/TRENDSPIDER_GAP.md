# TrendSpider Feature Gap Tracker

Updated: 2026-08-24 06:40 ICT

Purpose: track useful public TrendSpider capabilities against PTKT/SpiderTrade without copying proprietary code, private algorithms, branding, or UI. Status values: `IMPLEMENTED`, `PARTIAL`, `MISSING`, `REJECTED`, `NEEDS_RESEARCH`.

## Current baseline

| Capability | Status | PTKT evidence / note | Public TrendSpider basis |
|---|---|---|---|
| Closed-candle market-data pipeline with REST/WebSocket failover | IMPLEMENTED | `AUDIT.md` documents aligned/closed kline validation, backfill, caching and degraded-feed handling | Product charting/data workflow |
| Auto trendline analysis | IMPLEMENTED | `AUDIT.md` documents native-only Auto Trendline worker, ranking, violation semantics and rendering invariants | Automated chart analysis |
| Pivot / Auto Fib / Ichimoku confluence | IMPLEMENTED | `AUDIT.md` documents Daily Pivot, Fib, current-Kumo/Ichimoku and MTF evidence | Multi-factor technical analysis |
| Existing market scanner | PARTIAL | Scanner exists, but `main` does not expose one reusable strategy-script schema shared by scanner/checklist/alerts/backtests | TrendSpider visual scripting / scanner workflow |
| Smart watchlists driven by scan results | MISSING | A draft implementation exists in PR #5, not in `main` | TrendSpider watchlist/scanner workflow |
| Smart checklist | MISSING | A draft implementation exists in PR #5, not in `main` | TrendSpider Smart Checklist workflow |
| Reusable strategy scripts across scanner / alerts / tester | MISSING | PR #5 contains an experimental rule/script foundation but is stale/non-mergeable against current `main` | TrendSpider support states scripts can be written once and reused for scans, backtests and alerts |
| Dynamic level alerts | PARTIAL | Confirmed alerts exist; reusable touch/approach/reclaim/loss lifecycle semantics are not established | TrendSpider trade timing / alert workflow |
| Persistent alerts without a trigger-count cap | NEEDS_RESEARCH | Current PTKT alert lifecycle should be audited for equivalent expiry-only persistence semantics | TrendSpider March 2026 release notes added alerts with no trigger limit that remain active until expiration |
| Multi-factor alerts using the exact same saved strategy semantics | MISSING | No confirmed shared-script implementation on `main` | TrendSpider Sidekick/alert workflows |
| End-user Strategy Tester / backtester | PARTIAL | Calibration/walk-forward infrastructure exists, but there is no confirmed user-facing tester that replays the exact same saved setup semantics | TrendSpider Strategy Tester |
| Backtest anti-lookahead / candle-cutoff parity contract | NEEDS_RESEARCH | Existing engine logic is closed-candle focused, but the future Strategy Tester still needs an explicit no-future-data contract and regression fixtures | TrendSpider January 2026 changed candle-based exit PnL to use the triggering candle close instead of the next candle open, eliminating future dependency |
| Group Strategy Tester / multi-symbol batch backtest | MISSING | No confirmed implementation on `main` | TrendSpider July 2026 Group Strategy Tester |
| Paper forward-test strategy bots | PARTIAL | Paper Futures engine exists; rule-driven saved-strategy bots with forward-test parity are not confirmed | TrendSpider Strategy Bots |
| Sidekick chart analysis/chat | IMPLEMENTED | `AUDIT.md` documents Sidekick analysis/chat path and rate limiting | TrendSpider Sidekick AI |
| Sidekick as agent that creates/runs scanners, alerts, watchlists and backtests | MISSING | Current Sidekick is not confirmed as a typed orchestration layer over these tools | TrendSpider Sidekick AI workflows |
| Automated chart-pattern recognition | MISSING | No confirmed production pattern engine for cup-and-handle/triangles/wedges/channels/double top-bottom | TrendSpider May 2026 automated cup-and-handle recognition |
| Custom indicator scripting + AI coding workflow | MISSING | No confirmed sandboxed custom-indicator runtime on `main` | TrendSpider April/May 2026 custom scripting updates |
| ML Quant Lab / trainable predictive models | MISSING | Calibration exists but no user-facing model training lab | TrendSpider ML Quant Lab |
| Crypto-native seasonality / time-of-day behavior | MISSING | No confirmed feature | Adapt TrendSpider-style seasonality concepts to crypto hour/day/funding-window distributions |
| Market heat map / “what is happening now” derivatives context | PARTIAL | News/scanner/engine context exists; unified OI/funding/volume/volatility event surface is not confirmed | TrendSpider idea-generation workflow, adapted for Binance Futures |
| Equity fundamentals / SEC / analyst / options-broker aggregation | REJECTED | Not a priority for Binance Futures-first PTKT | TrendSpider supports these, but they do not materially improve the core crypto-futures workflow |

## Priority order

1. Re-implement the useful parts of PR #5 cleanly on current `main`, starting with a shared versioned Strategy Script schema and deterministic evaluator.
2. Prove identical `PASS / FAIL / UNKNOWN` results for a fixed candle cutoff across chart/checklist and scanner before wiring more surfaces.
3. Make Scanner consume saved Strategy Scripts and stamp every result with script/version/hash + candle cutoff.
4. Build Strategy Tester on the same evaluator with fees/slippage, explicit anti-lookahead rules, OOS split, walk-forward and per-symbol/timeframe metrics.
5. Add Dynamic + Multi-Factor Alerts using the same script semantics, including expiry-only persistent alerts where useful.
6. Connect saved strategies to paper-only forward-test bots.
7. Upgrade Sidekick into a typed orchestrator that can create/run/explain scanners, alerts, backtests and watchlists while deterministic engines remain authoritative.
8. Add a small, high-quality deterministic chart-pattern set before considering an ML lab.
9. Consider Group Strategy Tester and ML Quant Lab only after replay semantics and out-of-sample validation are trustworthy.

## Required invariants for TrendSpider-inspired upgrades

- Do not change Auto Trendline, Pivot, Fib or Ichimoku formulas merely to match a vendor screenshot.
- Same saved strategy definition must evaluate identically in chart/checklist, scanner, alerts and backtest for the same candle cutoff and data snapshot.
- Missing required data is `UNKNOWN`, never silently `PASS`.
- Backtests must record data/version hashes, use only information available at the simulated candle cutoff, and include regression tests against look-ahead leakage.
- ML or AI output may explain or translate intent, but cannot overwrite deterministic engine state or claim predictive edge without out-of-sample evidence.
- Real-money broker/exchange execution remains outside this parity track; paper forward testing comes first.

## Research sources checked this cycle

- TrendSpider support homepage, Visual Scripting section: scripts can be written once and reused for scanning, backtesting and alerts.
- TrendSpider January 2026 release notes: Sidekick alert creation/management and a Strategy Tester PnL logic change removing next-candle future dependency.
- TrendSpider March 2026 release notes: alerts can remain active until expiration without a trigger-count limit.
- TrendSpider May 2026 release index: automated cup-and-handle recognition and custom scripting updates.
- TrendSpider July 2026 release index: Group Strategy Tester and related backtesting/data updates.
