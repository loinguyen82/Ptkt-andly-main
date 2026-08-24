# TrendSpider Feature Gap Tracker

Updated: 2026-08-24 07:25 ICT

Purpose: track useful public TrendSpider capabilities against PTKT/SpiderTrade without copying proprietary code, private algorithms, branding, or UI. Status values: `IMPLEMENTED`, `PARTIAL`, `MISSING`, `REJECTED`, `NEEDS_RESEARCH`.

## Current baseline

| Capability | Status | PTKT evidence / note | Public TrendSpider basis |
|---|---|---|---|
| Closed-candle market-data pipeline with REST/WebSocket failover | IMPLEMENTED | `AUDIT.md` documents aligned/closed kline validation, backfill, caching and degraded-feed handling | Product charting/data workflow |
| Auto trendline analysis | IMPLEMENTED | `AUDIT.md` documents native-only Auto Trendline worker, ranking, violation semantics and rendering invariants | Automated chart analysis |
| Pivot / Auto Fib / Ichimoku confluence | IMPLEMENTED | `AUDIT.md` documents Daily Pivot, Fib, current-Kumo/Ichimoku and MTF evidence | Multi-factor technical analysis |
| Existing market scanner | PARTIAL | `src/features/scanner/marketScanner.ts` can now evaluate an optional shared Strategy Script after the base scanner cache, fail closed on missing provenance, and stamp accepted results with deterministic evaluation metadata; saved-script persistence/selection UI is still missing | TrendSpider visual scripting / scanner workflow |
| Smart watchlists driven by scan results | MISSING | Draft-only implementation remains in stale PR #5; not in `main` | TrendSpider watchlist/scanner workflow |
| Smart checklist | IMPLEMENTED | PR #17 merged as `1584f211...`; `src/features/analysis/smartChecklist.ts` derives presentation-only status from the resolved Four Tab snapshot | TrendSpider Smart Checklist workflow |
| Reusable strategy scripts across scanner / alerts / tester | PARTIAL | PR #19 landed the deterministic kernel. This branch wires Scanner as the first runtime consumer using the same evaluator, script hash, facts hash, candle cutoff and source snapshot ids; Alerts/Tester are not yet on the same saved-script path | TrendSpider support states scripts can be written once and reused for scans, backtests, Smart Checklists and alerts |
| Dynamic level alerts | PARTIAL | Confirmed alerts exist; reusable touch/approach/reclaim/loss lifecycle semantics are not established | TrendSpider trade timing / alert workflow |
| Persistent alerts without a trigger-count cap | NEEDS_RESEARCH | Current PTKT alert lifecycle still needs an explicit audit for expiry-only persistence semantics | TrendSpider March 2026 release notes added alerts with no trigger limit that remain active until expiration |
| Multi-factor alerts using the exact same saved strategy semantics | MISSING | Shared kernel is not yet connected to alerts | TrendSpider Sidekick/alert workflows |
| End-user Strategy Tester / backtester | PARTIAL | Protected walk-forward calibration exists and PR #17 exposed Group Strategy Tester aggregation, but there is not yet a saved-script entry/exit tester with the same semantics used by Scanner/Alerts | TrendSpider Strategy Tester |
| Backtest anti-lookahead / candle-cutoff parity contract | PARTIAL | Existing runtime is closed-candle-first; the Strategy Script kernel requires `candleCutoff` + deterministic evaluation provenance, and Scanner now uses the final closed Binance candle `closeTime` as that cutoff. Future tester replay fixtures still need to prove no future-data leakage | TrendSpider January 2026 changed candle-based exit PnL to use the triggering candle close instead of the next candle open, removing a future dependency |
| Group Strategy Tester / multi-symbol batch validation | IMPLEMENTED | PR #17 merged `src/calibration/group-strategy-tester.ts`; each symbol/timeframe keeps independent OOS provenance and candles are not pooled | TrendSpider July 2026 Group Strategy Tester |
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

1. Finish Scanner saved-script ergonomics: persist/select Strategy Scripts and expose the accepted result's script/evaluation provenance without changing scanner ranking.
2. Add nested logical blocks (`AND / OR / NOT`) only after the flat V1 kernel is stable, because TrendSpider publicly documents nested logical script blocks.
3. Build a saved-script Strategy Tester on the same evaluator with fees/slippage, explicit anti-lookahead rules, OOS split, walk-forward and per-symbol/timeframe metrics; reuse the existing Group Strategy Tester aggregation rather than creating a second batch engine.
4. Add Dynamic + Multi-Factor Alerts using the exact same script semantics, including expiry-only persistent alerts where useful.
5. Connect saved strategies to paper-only forward-test bots.
6. Upgrade Sidekick into a typed orchestrator that can create/run/explain scanners, alerts, backtests and watchlists while deterministic engines remain authoritative.
7. Add Smart Watchlists and a small, high-quality deterministic chart-pattern set.
8. Consider a sandboxed custom-indicator API and ML Quant Lab only after replay semantics and out-of-sample validation are trustworthy.

## Required invariants for TrendSpider-inspired upgrades

- Do not change Auto Trendline, Pivot, Fib or Ichimoku formulas merely to match a vendor screenshot.
- Same saved strategy definition must evaluate identically in chart/checklist, scanner, alerts and backtest for the same candle cutoff and data snapshot.
- Missing required data is `UNKNOWN`, never silently `PASS`.
- Every strategy evaluation must carry enough provenance to replay it: script hash, fact hash, symbol, timeframe, candle cutoff and source snapshot ids.
- Scanner cache stores the base scanner result only; Strategy Script evaluation happens after cache lookup so changing scripts cannot contaminate cached market analysis.
- Backtests must record data/version hashes, use only information available at the simulated candle cutoff, and include regression tests against look-ahead leakage.
- ML or AI output may explain or translate intent, but cannot overwrite deterministic engine state or claim predictive edge without out-of-sample evidence.
- Real-money broker/exchange execution remains outside this parity track; paper forward testing comes first.

## Research sources checked this cycle

- TrendSpider Help: `Scripts. Write once, use everywhere: scan, backtest, create alerts.` Public documentation states scripts can be used in Strategy Tester, Market Scanner, Smart Checklists and Multi-Factor Alerts and describes logical blocks using AND/OR/NOT.
- TrendSpider interface overview: Market Scanner, Strategy Tester and Multi-Factor Alerts share the same visual scripting concepts; scanner supports multiple timeframes.
- TrendSpider Strategy Tester documentation/FAQ: saved scripts can be transferred between Tester, Scanner and Multi-Factor Alerts.
- TrendSpider March 2026 release notes: alerts can remain active until expiration without a trigger-count limit.
- TrendSpider July 2026 release notes: Group Strategy Tester was added for testing the same strategy across a watchlist/portfolio.
- TrendSpider May 2026 release notes: automated cup-and-handle recognition and expanded custom scripting/Sidekick capabilities.
