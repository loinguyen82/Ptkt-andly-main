# TrendSpider Feature Gap Tracker

Updated: 2026-08-25 ICT

Purpose: track useful public TrendSpider capabilities against PTKT/SpiderTrade without copying proprietary code, private algorithms, branding, or UI. Status values: `IMPLEMENTED`, `PARTIAL`, `MISSING`, `REJECTED`, `NEEDS_RESEARCH`.

## Current baseline

| Capability | Status | PTKT evidence / note | Public TrendSpider basis |
|---|---|---|---|
| Closed-candle market-data pipeline with REST/WebSocket failover | IMPLEMENTED | `AUDIT.md` documents aligned/closed kline validation, backfill, caching and degraded-feed handling | Product charting/data workflow |
| Auto trendline analysis | IMPLEMENTED | `AUDIT.md` documents native-only Auto Trendline worker, ranking, violation semantics and rendering invariants | Automated chart analysis |
| Pivot / Auto Fib / Ichimoku confluence | IMPLEMENTED | `AUDIT.md` documents Daily Pivot, Fib, current-Kumo/Ichimoku and MTF evidence | Multi-factor technical analysis |
| Existing market scanner | PARTIAL | `src/features/scanner/marketScanner.ts` evaluates an optional shared Strategy Script after base scanner cache, fails closed on missing provenance and stamps accepted results with deterministic evaluation metadata. Scanner facts remain intentionally bounded to current PTKT market/Trendline evidence | TrendSpider Market Scanner uses the shared visual scripting model, supports multiple timeframes and can load saved templates |
| Script Manager / saved strategy library | PARTIAL | `strategyScriptLibrary.ts` validates/persists V1 scripts and protects built-ins/duplicate IDs. Saved Four-Tab-compatible scripts are reusable by Scanner, Strategy Tester, Smart Checklist and local in-app Strategy Script Alerts. A richer shared no-code editor/Send-To workflow is still missing | TrendSpider Script Manager organizes templates for Multi-Factor Alerts, Market Scanner and Backtesting |
| Smart watchlists driven by scan results | MISSING | Draft-only implementation remains outside `main` | TrendSpider watchlist/scanner workflow |
| Smart checklist | IMPLEMENTED | `smartChecklist.ts` remains presentation-only; `SmartChecklistStrategyPanel.tsx` can load a saved Four-Tab-compatible Strategy Script and evaluate it through the same deterministic kernel/facts/provenance used by Tester. It fails closed if the exact primary closed candle at the snapshot cutoff is unavailable | TrendSpider Smart Checklist workflow and saved Script loading |
| Reusable strategy scripts across scanner / alerts / tester / checklist | IMPLEMENTED | The same deterministic Strategy Script kernel now has bounded consumers in Scanner, protected Strategy Tester, Smart Checklist and local in-app Strategy Script Alerts. Alerts snapshot the script when armed, evaluate only at the exact Four-Tab closed-candle cutoff and retain script/fact/evaluation provenance | TrendSpider support states scripts can be written once and reused for scans, backtests, Smart Checklists and alerts |
| Dynamic level alerts | PARTIAL | Confirmed scenario alerts and saved Strategy Script rising-edge alerts exist. A generalized reusable touch/approach/reclaim/loss level lifecycle is still not established | TrendSpider trade timing / alert workflow |
| Persistent alerts without a trigger-count cap | PARTIAL | Repo persistence now has explicit calendar expiry: `public.alerts.expires_at`, terminal `EXPIRED`, owner-scoped expiry sweep before list, a 30-day bounded default, explicit future expiry up to 365 days, legacy backfill and no trigger-count field. Backend market evaluation/push execution is still not confirmed, and this migration has not been verified against the actual Ptkt-adly production Supabase project | TrendSpider March 2026 release notes added alerts with no trigger limit that remain active until expiration |
| Multi-factor alerts using the exact same saved strategy semantics | IMPLEMENTED | `strategy-script-alert.ts`, `use-strategy-script-alerts.ts` and `StrategyScriptAlertControls.tsx` arm an immutable saved Four-Tab script snapshot, baseline it on the exact closed primary candle, evaluate later snapshots through `evaluateFourTabStrategyScript`, fail closed on missing/unknown data, emit only on a later non-ready/unknown -> READY edge and record scriptHash/factsHash/evaluationId/cutoff/snapshotIds. This is local in-app execution; backend market evaluation/push execution remains separate | TrendSpider Sidekick/alert workflows |
| End-user Strategy Tester / backtester | IMPLEMENTED | `StrategyTesterWorkspace` exposes bounded historical loading/configuration/results over the protected Four-Tab historical fact producer. Tester preserves live Binance metadata gating, saved entry/exit scripts, direction, bounded depth/window, fees/slippage, OOS cutoff, next-open execution and deterministic provenance | TrendSpider Strategy Tester uses entry/exit scripts with timeframe/depth/direction/trade-cost settings |
| Backtest anti-lookahead / candle-cutoff parity contract | IMPLEMENTED | Historical production slices every supplied timeframe to the same primary closed-candle cutoff before protected engines run; incomplete protected/MTF inputs emit no frame. Signals execute only on a later bar and the bounded UI/loader retains these invariants | PTKT keeps a stricter closed-candle/next-open contract to avoid future dependency |
| Group Strategy Tester / multi-symbol batch validation | IMPLEMENTED | Protected per-symbol/timeframe Tester results feed the existing `group-strategy-tester` aggregation. `GroupStrategyVarianceExplorer` records successful runs in bounded in-memory cohorts and ranks robustness without creating a second replay engine | TrendSpider July 2026 Group Strategy Tester / Strategy Variance Explorer |
| Paper forward-test strategy bots | PARTIAL | `paperStrategyBot.ts` now provides a pure local paper-only saved-Strategy-Script state machine. It arms from an exact closed Four-Tab primary candle, snapshots/hashes entry and optional exit scripts, evaluates only later exact cutoffs, owns only its generated paper position, and executes signals only at the immutable open of the exact next running primary candle. Missed openings are recorded instead of retroactively filled. End-user arm/disarm/sizing UI, persistence and a cloud path that preserves next-open execution semantics are still missing | TrendSpider Strategy Bots |
| Sidekick chart analysis/chat | IMPLEMENTED | `AUDIT.md` documents Sidekick analysis/chat path and rate limiting | TrendSpider Sidekick AI |
| Sidekick as agent that creates/runs scanners, alerts, watchlists and backtests | MISSING | Current Sidekick is not confirmed as a typed orchestration layer over these tools | TrendSpider Sidekick AI workflows |
| Automated chart-pattern recognition | MISSING | No confirmed production pattern engine for cup-and-handle/triangles/wedges/channels/double top-bottom | TrendSpider automated pattern recognition |
| Custom indicator scripting + AI coding workflow | MISSING | No confirmed sandboxed custom-indicator runtime on `main` | TrendSpider custom indicator workflow |
| ML Quant Lab / trainable predictive models | MISSING | Calibration exists but no user-facing model training lab | TrendSpider ML Quant Lab |
| Crypto-native seasonality / time-of-day behavior | MISSING | No confirmed feature | Adapt seasonality concepts to crypto hour/day/funding-window distributions |
| Market heat map / “what is happening now” derivatives context | PARTIAL | News/scanner/engine context exists; unified OI/funding/volume/volatility event surface is not confirmed | TrendSpider idea-generation workflow, adapted for Binance Futures |
| Equity fundamentals / SEC / analyst / options-broker aggregation | REJECTED | Not a priority for Binance Futures-first PTKT | Product divergence |

## Priority order

Completed parity milestones:

1. **DONE** — bounded saved-script Strategy Tester UI/data loader on the protected historical fact producer.
2. **DONE** — feed per-symbol/timeframe Tester results into Group Strategy aggregation and expose a bounded variance explorer without a second replay engine.
3. **DONE** — Smart Checklist loads the same saved Four-Tab Strategy Script semantics and uses the exact closed primary candle at the Four-Tab cutoff.
4. **DONE** — local in-app Dynamic + Multi-Factor Alerts arm the same saved Four-Tab Strategy Script semantics, fail closed on exact-candle gaps/UNKNOWN data and emit deterministic rising-edge events with replay provenance.
5. **DONE IN REPO** — persistent alert lifecycle is bounded by calendar expiry with terminal `EXPIRED`, a 30-day default, explicit expiry support and no trigger-count cap. Production Supabase rollout remains an environment/deployment verification item, not a reason to claim backend market execution.
6. **DONE CORE** — local paper Strategy Bot state machine reuses saved Four-Tab Strategy Script semantics and Tester-style close-signal -> exact-next-open execution without live-price substitution or retroactive fills. End-user controls/persistence remain separate.

Next work:

1. Finish the paper-only saved-strategy bot product surface: bounded arm/disarm and sizing controls, local persistence/runtime wiring, explicit ownership/history, and no cloud sync until a backend execution contract can preserve exact next-open semantics.
2. Add nested logical blocks (`AND / OR / NOT`) only when a concrete Scanner/Tester/Alert/Bot strategy cannot be expressed safely by flat V1.
3. Upgrade Sidekick into a typed orchestrator that can create/run/explain scanners, alerts, backtests and watchlists while deterministic engines remain authoritative.
4. Add Smart Watchlists and a small, high-quality deterministic chart-pattern set.
5. Consider a richer no-code script builder, sandboxed custom-indicator API and ML Quant Lab only after replay semantics and out-of-sample validation are trustworthy.

## Required invariants for TrendSpider-inspired upgrades

- Do not change Auto Trendline, Pivot, Fib or Ichimoku formulas merely to match a vendor screenshot.
- Same saved strategy definition must evaluate identically in chart/checklist, scanner, alerts and backtest for the same candle cutoff and data snapshot.
- Missing required data is `UNKNOWN`, never silently `PASS`.
- Every strategy evaluation must carry enough provenance to replay it: script hash, fact hash, symbol, timeframe, candle cutoff and source snapshot ids.
- Scanner cache stores the base scanner result only; Strategy Script evaluation happens after cache lookup so changing scripts cannot contaminate cached market analysis.
- Changing or editing the selected Scanner Strategy Script must invalidate the visible result set without discarding base market cache.
- Saved-script writes must reject malformed scripts, duplicate IDs and built-in ID collisions; system templates remain read-only and cloneable.
- Smart Checklist `market.close` must come from the exact closed primary candle matching `snapshot.asOfCloseTime`; live/forming or adjacent candles must never be substituted.
- Saved Strategy Script Alerts must snapshot the script at arm time, establish a baseline on the exact closed primary candle, never substitute live/forming/adjacent prices, and emit only on a later transition into `READY`.
- Disarming an alert stops future evaluation state but does not rewrite prior emitted alert history/provenance.
- Persistent alert expiry is calendar-time lifecycle only: `ACTIVE` and `PAUSED` may become terminal `EXPIRED`; expiry does not imply or substitute a market evaluator, trigger counter or execution engine.
- Paper Strategy Bots must snapshot/hash saved scripts when armed, baseline without retroactive trading, evaluate only exact closed primary candles and execute entry/exit only at the immutable open of the exact next primary candle. A missed opening must remain missed; live ticker/mark or an adjacent candle must never substitute.
- A paper bot may close only the position id created and owned by that bot. Manual/external closure is reconciled fail-closed and must not cause the bot to close another paper position.
- Backtest fact frames must map to an actual closed replay bar. Entry/exit conditions are evaluated at that closed-bar cutoff and may execute only on a later bar; a signal with no later execution bar cannot create a trade.
- Historical fact production must slice every supplied timeframe to the same primary candle cutoff before any protected engine runs; incomplete protected/MTF snapshots must not emit a frame.
- Backtests must record data/script/test hashes, never scale into a position unless a future version explicitly models it, and include regression tests against look-ahead leakage.
- Group Strategy aggregation consumes completed protected Tester results; it must not re-run or reinterpret historical engine state.
- ML or AI output may explain or translate intent, but cannot overwrite deterministic engine state or claim predictive edge without out-of-sample evidence.
- Real-money broker/exchange execution remains outside this parity track; paper forward testing comes first.

## Research sources checked this cycle

- TrendSpider Help — Script Manager: https://help.trendspider.com/kb/scripts/script-manager
- TrendSpider Help — Scripts. Write once, use everywhere: https://help.trendspider.com/kb/scripts/scripts-scripts-everywhere-scan-backtest-create-alerts
- TrendSpider Help — Smart Watchlists: https://help.trendspider.com/kb/scanner/using-smart-watchlists
- TrendSpider Help — Creating a New Strategy: https://help.trendspider.com/kb/strategy-tester/accessing-and-using-the-strategy-tester
- TrendSpider Help — Group Strategy Tester / Strategy Variance Explorer: https://help.trendspider.com/kb/strategy-tester/strategy-variance-explorer
- TrendSpider Help — Smart Checklist: saved Script templates can be loaded into the checklist workflow.
- TrendSpider Help / Sidekick alert workflow: when duration is omitted, Sidekick documents a 30-calendar-day default for alerts.
- TrendSpider March 2026 software update: alerts may omit a trigger limit and remain active until expiration.
- TrendSpider Market Scanner docs: scanner supports multiple timeframes; PTKT intentionally retains closed-candle-only protected engine semantics.
- TrendSpider Software Updates checked 2026-08-24: July 2026 Group Strategy Tester remains the latest release materially affecting PTKT strategy/testing priorities; later equity-data additions remain outside PTKT core scope.
