# TrendSpider Feature Gap Tracker

Updated: 2026-08-24 05:41 ICT

Purpose: track useful public TrendSpider capabilities against PTKT/SpiderTrade without copying proprietary code, private algorithms, branding, or UI. Status values: `IMPLEMENTED`, `PARTIAL`, `MISSING`, `REJECTED`, `NEEDS_RESEARCH`.

## Current baseline

| Capability | Status | PTKT evidence / note | Public TrendSpider basis |
|---|---|---|---|
| Closed-candle market-data pipeline with REST/WebSocket failover | IMPLEMENTED | `AUDIT.md` documents aligned/closed kline validation, backfill, caching and degraded-feed handling | Product charting/data workflow |
| Auto trendline analysis | IMPLEMENTED | `AUDIT.md` documents native-only Auto Trendline worker, ranking, violation semantics and rendering invariants | Automated chart analysis |
| Pivot / Auto Fib / Ichimoku confluence | IMPLEMENTED | `AUDIT.md` documents Daily Pivot, Fib, current-Kumo/Ichimoku and MTF evidence | Multi-factor technical analysis |
| Existing market scanner | PARTIAL | Scanner exists, but `main` does not expose one reusable strategy-script schema shared by scanner/checklist/alerts/backtests | https://trendspider.com/product/find-high-quality-trading-ideas/ |
| Smart watchlists driven by scan results | MISSING | A draft implementation exists in PR #5, not in `main` | https://help.trendspider.com/kb/charting/interface-overview |
| Smart checklist | MISSING | A draft implementation exists in PR #5, not in `main` | https://help.trendspider.com/kb/right-sidebar/smart-checklist-widget |
| Reusable strategy scripts across scanner / alerts / tester | MISSING | PR #5 contains an experimental rule/script foundation but is draft and currently not mergeable with `main` | https://help.trendspider.com/kb/charting/interface-overview and https://help.trendspider.com/kb/strategy-tester/accessing-and-using-the-strategy-tester |
| Dynamic level alerts | PARTIAL | Confirmed alerts exist; dynamic touch/approach/reclaim/loss lifecycle is not established as a reusable public rule layer | https://trendspider.com/product/trade-timing-and-execution-tools/ |
| Multi-factor alerts using the exact same saved strategy semantics | MISSING | No confirmed shared-script implementation on `main` | https://trendspider.com/product/trade-timing-and-execution-tools/ |
| End-user Strategy Tester / backtester | PARTIAL | Calibration/walk-forward infrastructure exists, but there is no confirmed user-facing tester that replays the exact same saved setup semantics | https://help.trendspider.com/kb/strategy-tester/understanding-strategy-tester-from-trendspider |
| Group Strategy Tester / multi-symbol batch backtest | MISSING | No confirmed implementation on `main` | https://trendspider.com/blog/category/software-updates/ (July 2026 update) |
| Paper forward-test strategy bots | PARTIAL | Paper Futures engine exists; rule-driven saved-strategy bots with forward-test parity are not confirmed | https://trendspider.com/product/trade-timing-and-execution-tools/ |
| Sidekick chart analysis/chat | IMPLEMENTED | `AUDIT.md` documents Sidekick analysis/chat path and rate limiting | https://trendspider.com/product/sidekick-ai-trading-assistant/ |
| Sidekick as agent that creates/runs scanners, alerts, watchlists and backtests | MISSING | Current Sidekick is not confirmed as a typed orchestration layer over these tools | https://trendspider.com/product/sidekick-ai-trading-assistant/ |
| Automated chart-pattern recognition | MISSING | No confirmed production pattern engine for cup-and-handle/triangles/wedges/channels/double top-bottom etc. | https://trendspider.com/blog/category/software-updates/ (May 2026 automated cup-and-handle update) |
| Custom indicator scripting + AI coding workflow | MISSING | No confirmed sandboxed custom-indicator runtime on `main` | https://trendspider.com/product/analyze-and-chart-any-market-asset/ and April/May 2026 release notes |
| ML Quant Lab / trainable predictive models | MISSING | Calibration exists but no user-facing model training lab | https://trendspider.com/product/machine-learning-quant-trading-strategy-lab/ |
| Crypto-native seasonality / time-of-day behavior | MISSING | No confirmed feature | TrendSpider seasonality concept; crypto adaptation should use hour/day/funding-window distributions |
| Market heat map / "what is happening now" derivatives context | PARTIAL | News/scanner/engine context exists; unified OI/funding/volume/volatility event surface is not confirmed | TrendSpider idea-generation workflow, adapted for Binance Futures |
| Equity fundamentals / SEC / analyst / options-broker aggregation | REJECTED | Not a priority for Binance Futures-first PTKT | TrendSpider supports these, but they do not materially improve the core crypto-futures workflow |

## Priority order

1. Reconcile PR #5 with current `main` or re-implement its useful pieces cleanly: shared versioned Strategy Script schema, Smart Checklist, Smart Watchlist.
2. Make Scanner consume saved Strategy Scripts and stamp every result with script/version/hash + candle cutoff.
3. Build Strategy Tester on the same evaluator with fees/slippage, OOS split, walk-forward and per-symbol/timeframe metrics.
4. Add Dynamic + Multi-Factor Alerts using the same script semantics.
5. Connect saved strategies to paper-only forward-test bots.
6. Upgrade Sidekick into a typed orchestrator that can create/run/explain scanners, alerts, backtests and watchlists while deterministic engines remain authoritative.
7. Add a small, high-quality deterministic chart-pattern set before considering an ML lab.
8. Consider Group Strategy Tester and ML Quant Lab only after replay semantics and out-of-sample validation are trustworthy.

## Required invariants for TrendSpider-inspired upgrades

- Do not change Auto Trendline, Pivot, Fib or Ichimoku formulas merely to match a vendor screenshot.
- Same saved strategy definition must evaluate identically in chart/checklist, scanner, alerts and backtest for the same candle cutoff and data snapshot.
- Missing required data is `UNKNOWN`, never silently `PASS`.
- Backtests must record data/version hashes and avoid look-ahead leakage.
- ML or AI output may explain or translate intent, but cannot overwrite deterministic engine state or claim predictive edge without out-of-sample evidence.
- Real-money broker/exchange execution remains outside this parity track; paper forward testing comes first.

## Research sources checked this cycle

- https://trendspider.com/product/find-high-quality-trading-ideas/
- https://trendspider.com/product/trade-timing-and-execution-tools/
- https://trendspider.com/product/sidekick-ai-trading-assistant/
- https://trendspider.com/product/machine-learning-quant-trading-strategy-lab/
- https://help.trendspider.com/kb/charting/interface-overview
- https://help.trendspider.com/kb/strategy-tester/accessing-and-using-the-strategy-tester
- https://help.trendspider.com/kb/strategy-tester/understanding-strategy-tester-from-trendspider
- https://trendspider.com/blog/category/software-updates/
