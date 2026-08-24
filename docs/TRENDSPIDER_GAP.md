# TrendSpider Feature Gap Tracker

Updated: 2026-08-24 11:38 ICT

Purpose: track useful public TrendSpider capabilities against PTKT/SpiderTrade without copying proprietary code, private algorithms, branding, or UI. Status values: `IMPLEMENTED`, `PARTIAL`, `MISSING`, `REJECTED`, `NEEDS_RESEARCH`.

## Current baseline

| Capability | Status | PTKT evidence / note | Public TrendSpider basis |
|---|---|---|---|
| Closed-candle market-data pipeline with REST/WebSocket failover | IMPLEMENTED | `AUDIT.md` documents aligned/closed kline validation, backfill, caching and degraded-feed handling | Product charting/data workflow |
| Auto trendline analysis | IMPLEMENTED | `AUDIT.md` documents native-only Auto Trendline worker, ranking, violation semantics and rendering invariants | Automated chart analysis |
| Pivot / Auto Fib / Ichimoku confluence | IMPLEMENTED | `AUDIT.md` documents Daily Pivot, Fib, current-Kumo/Ichimoku and MTF evidence | Multi-factor technical analysis |
| Existing market scanner | PARTIAL | `src/features/scanner/marketScanner.ts` evaluates an optional shared Strategy Script after the base scanner cache, fails closed on missing provenance, and stamps accepted results with deterministic evaluation metadata. Scanner now selects, creates, edits, clones, imports and deletes persisted V1 scripts; result cards surface script/evaluation provenance. Scanner facts remain intentionally bounded to current PTKT market/Trendline evidence | TrendSpider Market Scanner uses the shared visual scripting model, supports multiple timeframes and can load saved templates |
| Script Manager / saved strategy library | PARTIAL | `src/features/strategy/strategyScriptLibrary.ts` validates/persists V1 scripts and protects built-ins/duplicate IDs. `StrategyScriptManager.tsx` adds create/edit/clone/import/delete through a validated JSON editor, with library-change events so an edited selected script invalidates stale Scanner results. It is still Scanner-local and not yet a shared no-code editor/Send-To workflow across Tester/Alerts/Checklist | TrendSpider Script Manager organizes templates for Multi-Factor Alerts, Market Scanner and Backtesting, supports create/edit/delete/clone and Send To workflows |
| Smart watchlists driven by scan results | MISSING | Draft-only implementation remains in stale PR #5; not in `main` | TrendSpider watchlist/scanner workflow |
| Smart checklist | IMPLEMENTED | PR #17 merged as `1584f211...`; `src/features/analysis/smartChecklist.ts` derives presentation-only status from the resolved Four Tab snapshot | TrendSpider Smart Checklist workflow |
| Reusable strategy scripts across scanner / alerts / tester | PARTIAL | Deterministic kernel + Scanner consumer + persisted authoring are implemented. `src/features/strategy/strategyTester.ts` reuses the exact evaluator for historical entry/exit frames, and `historicalFactFrames.ts` now produces those frames from the protected Four-Tab engine stack at closed-candle cutoffs. Tester UI/data loading and Alerts/Smart Checklist library loading are not yet wired | TrendSpider support states scripts can be written once and reused for scans, backtests, Smart Checklists and alerts |
| Dynamic level alerts | PARTIAL | Confirmed alerts exist; reusable touch/approach/reclaim/loss lifecycle semantics are not established | TrendSpider trade timing / alert workflow |
| Persistent alerts without a trigger-count cap | NEEDS_RESEARCH | Current PTKT alert lifecycle still needs an explicit audit for expiry-only persistence semantics | TrendSpider March 2026 release notes added alerts with no trigger limit that remain active until expiration |
| Multi-factor alerts using the exact same saved strategy semantics | MISSING | Shared kernel is not yet connected to alerts | TrendSpider Sidekick/alert workflows |
| End-user Strategy Tester / backtester | PARTIAL | `src/features/strategy/strategyTester.ts` provides deterministic saved-script replay with next-open execution, costs/slippage, OOS cutoff and trade provenance. `src/features/strategy/historicalFactFrames.ts` now rebuilds protected Four-Tab facts from cutoff-sliced primary/lower/higher/Daily histories and emits only protected+MTF-complete frames. End-user historical loading/configuration/results UI is still missing | TrendSpider Strategy Tester uses entry/exit scripts with timeframe/depth/direction/trade-cost settings; Group Strategy Tester expands the same strategy across symbols/timeframes |
| Backtest anti-lookahead / candle-cutoff parity contract | PARTIAL | Tester execution already requires closed-bar fact cutoffs and later-bar execution. The protected historical producer now slices every supplied timeframe to `closeTime <= cutoff` before rebuilding Four-Tab, rejects non-monotonic closed histories, and fails closed when protected/MTF inputs are incomplete. A bounded end-user loader/UI still needs to preserve these invariants | TrendSpider Strategy Tester evaluates historical entry/exit conditions and exposes configurable trade cost/depth; PTKT keeps a stricter closed-candle/next-open execution contract to avoid future dependency |
| Group Strategy Tester / multi-symbol batch validation | IMPLEMENTED | PR #17 merged `src/calibration/group-strategy-tester.ts`; each symbol/timeframe keeps independent OOS provenance and candles are not pooled | TrendSpider July 2026 Group Strategy Tester |
| Paper forward-test strategy bots | PARTIAL | Paper Futures engine exists; rule-driven saved-strategy bots with forward-test parity are not confirmed | TrendSpider Strategy Bots |
| Sidekick chart analysis/chat | IMPLEMENTED | `AUDIT.md` documents Sidekick analysis/chat path and rate limiting | TrendSpider Sidekick AI |
| Sidekick as agent that creates/runs scanners, alerts, watchlists and backtests | MISSING | Current Sidekick is not confirmed as a typed orchestration layer over these tools | TrendSpider Sidekick AI workflows |
| Automated chart-pattern recognition | MISSING | No confirmed production pattern engine for cup-and-handle/triangles/wedges/channels/double top-bottom | TrendSpider May 2026 automated cup-and-handle recognition |
| Custom indicator scripting + AI coding workflow | MISSING | No confirmed sandboxed custom-indicator runtime on `main` | TrendSpider custom indicator workflow |
| ML Quant Lab / trainable predictive models | MISSING | Calibration exists but no user-facing model training lab | TrendSpider ML Quant Lab |
| Crypto-native seasonality / time-of-day behavior | MISSING | No confirmed feature | Adapt TrendSpider-style seasonality concepts to crypto hour/day/funding-window distributions |
| Market heat map / “what is happening now” derivatives context | PARTIAL | News/scanner/engine context exists; unified OI/funding/volume/volatility event surface is not confirmed | TrendSpider idea-generation workflow, adapted for Binance Futures |
| Equity fundamentals / SEC / analyst / options-broker aggregation | REJECTED | Not a priority for Binance Futures-first PTKT. TrendSpider's 2026-08-18 segment-revenue/KPI update reinforces this product divergence rather than creating a PTKT core gap | TrendSpider supports deep equity fundamental/alternative data, including segment revenue and company KPIs |

## Priority order

1. Expose a bounded saved-script Strategy Tester UI/data loader on top of the protected historical fact producer: select entry/exit scripts, direction, historical depth, fees/slippage and OOS cutoff while preserving closed-candle/next-open semantics.
2. Feed per-symbol/timeframe Strategy Tester results into the existing Group Strategy Tester aggregation rather than creating a second batch engine.
3. Make Smart Checklist load the same saved Strategy Script library entry so chart/scanner/tester parity is proven before alerts or bots.
4. Add nested logical blocks (`AND / OR / NOT`) only when a concrete Scanner/Tester use case requires them; flat V1 remains safer while parity semantics are still being proven.
5. Add Dynamic + Multi-Factor Alerts using the exact same script semantics, including expiry-only persistent alerts where useful.
6. Connect saved strategies to paper-only forward-test bots.
7. Upgrade Sidekick into a typed orchestrator that can create/run/explain scanners, alerts, backtests and watchlists while deterministic engines remain authoritative.
8. Add Smart Watchlists and a small, high-quality deterministic chart-pattern set.
9. Consider a richer no-code script builder, sandboxed custom-indicator API and ML Quant Lab only after replay semantics and out-of-sample validation are trustworthy.

## Required invariants for TrendSpider-inspired upgrades

- Do not change Auto Trendline, Pivot, Fib or Ichimoku formulas merely to match a vendor screenshot.
- Same saved strategy definition must evaluate identically in chart/checklist, scanner, alerts and backtest for the same candle cutoff and data snapshot.
- Missing required data is `UNKNOWN`, never silently `PASS`.
- Every strategy evaluation must carry enough provenance to replay it: script hash, fact hash, symbol, timeframe, candle cutoff and source snapshot ids.
- Scanner cache stores the base scanner result only; Strategy Script evaluation happens after cache lookup so changing scripts cannot contaminate cached market analysis.
- Changing or editing the selected Scanner Strategy Script must invalidate the visible result set (without discarding base market cache) so old-script results cannot be mislabeled as new-script results.
- Saved-script writes must reject malformed scripts, duplicate IDs and built-in ID collisions; system templates remain read-only and cloneable.
- Backtest fact frames must map to an actual closed replay bar. Entry/exit conditions are evaluated at that closed-bar cutoff and may execute only on a later bar; a signal with no later execution bar cannot create a trade.
- Historical fact production must slice every supplied timeframe to the same primary candle cutoff before any protected engine runs; incomplete protected/MTF snapshots must not emit a frame.
- Backtests must record data/script/test hashes, never scale into a position unless a future version explicitly models it, and include regression tests against look-ahead leakage.
- ML or AI output may explain or translate intent, but cannot overwrite deterministic engine state or claim predictive edge without out-of-sample evidence.
- Real-money broker/exchange execution remains outside this parity track; paper forward testing comes first.

## Research sources checked this cycle

- TrendSpider Help — Script Manager: https://help.trendspider.com/kb/scripts/script-manager — templates are organized in one manager for Multi-Factor Alerts, Market Scanner and Backtesting; public docs describe create/edit/delete/clone and Send To Alert / Strategy Explorer / Market Scanner / Sidebar workflows.
- TrendSpider Help — Scripts. Write once, use everywhere: https://help.trendspider.com/kb/scripts/scripts-scripts-everywhere-scan-backtest-create-alerts — the same saved entry logic can seed Strategy Tester, Scanner and Multi-Factor Alerts.
- TrendSpider Help — Smart Watchlists: https://help.trendspider.com/kb/scanner/using-smart-watchlists — saved scans can be exposed and refreshed from the watchlist/sidebar workflow.
- TrendSpider Help — Creating a New Strategy: https://help.trendspider.com/kb/strategy-tester/accessing-and-using-the-strategy-tester — Strategy Tester defines entry/exit with Scripts and publicly exposes timeframe, depth, direction and trade cost.
- TrendSpider Help — Group Strategy Tester: https://help.trendspider.com/kb/strategy-tester/strategy-variance-explorer — one or more strategies can be tested across symbols/timeframes; results are presented together for variance/robustness analysis.
- TrendSpider Alerts FAQ / Scanner FAQ: saved Script Manager templates transfer between Alerts, Scanner and Strategy Tester.
- TrendSpider Help — Smart Checklist: a saved Script template can be loaded directly into the checklist widget.
- TrendSpider Market Scanner docs: the scanner supports multiple timeframes and evaluates the latest closed candle unless force/current-price mode is explicitly enabled; PTKT intentionally retains closed-candle-only engine semantics.
- TrendSpider Software Updates checked 2026-08-24: https://trendspider.com/blog/category/software-updates/ — the latest listed update remains **August 18, 2026** segment-revenue/company-KPI data. July 2026 Group Strategy Tester remains the latest release that materially changes PTKT's strategy/testing priority.
