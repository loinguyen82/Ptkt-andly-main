# TrendSpider-inspired roadmap for SpiderTrade

Updated: 2026-08-23

This document maps the useful parts of TrendSpider's current product into SpiderTrade without copying proprietary code, private algorithms, branding, or UI. The goal is to reproduce product capabilities using SpiderTrade's own deterministic engines and crypto-futures data model.

## Product rule

SpiderTrade should not become a clone of TrendSpider. The strongest idea to adopt is the workflow:

```text
market data
  -> reusable rule/script
  -> chart/checklist
  -> scanner/watchlist
  -> backtest
  -> alert
  -> forward test/paper bot
  -> Sidekick agent orchestration
```

The same rule semantics should be reusable across every stage. This prevents Scanner, Alerts, Strategy Tester and AI from disagreeing about what a setup means.

## Current SpiderTrade baseline

Already present in the repository:

- Closed-candle-first Binance market data with REST/WebSocket failover.
- Auto Trendline worker and ranked support/resistance projections.
- Classic Daily Pivot.
- Auto Fib.
- Spidertrend Ichimoku with regimes, reactions, targets, confidence and MTF context.
- Confluence/scenario orchestration.
- Market Scanner.
- Confirmed alerts.
- Market news.
- Sidekick analyze/chat API.
- Paper Futures account and execution simulation.
- Engine snapshots and calibration/walk-forward infrastructure.

That means the next gains come from workflow and reusability, not from adding dozens of unrelated indicators.

## Phase 1 — workflow foundation

Status: started on `feat/trendspider-workflow`.

### Reusable Strategy Rule Engine

Added `src/features/strategy/ruleEngine.ts`.

Purpose:

- One deterministic condition format.
- Explicit `PASS / FAIL / UNKNOWN` handling.
- Required rules cannot silently pass when data is missing.
- Weighted score and data-coverage score are separate.
- Designed to become the common evaluator for checklist, scan filters, alerts and backtests.

### Smart Checklist

Added `src/features/strategy/SmartChecklistPanel.tsx` and mounted it in the Market tools panel.

The first preset checks setup quality instead of pretending to predict a trade:

- momentum data availability;
- engine data quality;
- engine confidence/clarity;
- MTF coverage;
- confirmed/active technical rules;
- volume participation;
- extreme funding filter.

It explicitly keeps `UNKNOWN` separate from `FAIL` and does not convert its score into a win probability.

### Smart Watchlist

Added `src/features/scanner/SmartWatchlistPanel.tsx` and mounted it below Scanner.

Behavior:

- takes the strongest current Scanner results;
- sorts by score then distance to price;
- preserves manual pin priority while a result remains in the scan universe;
- opens the selected symbol/timeframe through the existing Scanner selection path;
- stores only watchlist preferences in local storage; it does not mutate engine state.

## Phase 2 — highest priority after Phase 1

### 1. Shared Strategy Script schema

Upgrade `StrategyCondition[]` into versioned scripts:

```ts
interface StrategyScript {
  version: 1;
  id: string;
  name: string;
  mode: "ALL" | "ANY" | "WEIGHTED";
  conditions: StrategyCondition[];
  entrySide?: "LONG" | "SHORT" | "BOTH";
  timeframePolicy: "PRIMARY" | "MULTI_TIMEFRAME";
}
```

Every script must have a stable hash so the same definition can be replayed in Scanner, Alerts and Backtests.

### 2. Multi-factor Scanner

The current scanner is primarily a strong reaction/trendline opportunity scanner. Add a script-aware layer that can combine:

- Trendline reaction/break confirmation;
- Pivot position/reclaim/loss;
- Fib reaction;
- Ichimoku regime/rules;
- RSI/MACD/volume;
- funding;
- open interest and OI delta;
- long/short ratio;
- volatility/ATR;
- MTF alignment.

Required invariant: a scan result must carry the exact script id/hash and candle cutoff that produced it.

### 3. Strategy Tester

Build on the existing closed-candle and calibration infrastructure instead of inventing a second backtest engine.

Minimum outputs:

- number of trades;
- win rate;
- expectancy;
- profit factor;
- max drawdown;
- average R multiple;
- long/short split;
- fee and slippage assumptions;
- equity curve;
- per-symbol and per-timeframe breakdown;
- in-sample vs out-of-sample split;
- walk-forward result.

Do not optimize on the same future slice used for evaluation.

### 4. Dynamic + Multi-factor Alerts

TrendSpider separates dynamic level alerts from complex multi-factor alerts. SpiderTrade should do the same:

- Dynamic: touch, approach, confirmed break, reclaim, loss of trendline/pivot/fib/Ichimoku level.
- Multi-factor: evaluate a saved Strategy Script on candle close.

All alert events should include `symbol`, `timeframe`, `cutoff`, `scriptHash`, `snapshotId` and evidence.

## Phase 3 — Sidekick becomes an agent

The present Sidekick should evolve from analysis/chat into an orchestrator over deterministic tools.

Example user commands:

- "Quét top Futures xem coin nào đang retest trendline 4H, volume tăng và funding chưa nóng."
- "Tạo cảnh báo khi BTC đóng nến 1H trên Kijun và reclaim Pivot."
- "Backtest setup này trên BTC/ETH 1H trong 12 tháng."
- "Lưu scan này thành watchlist."
- "Giải thích vì sao backtest tháng này kém hơn tháng trước."

Agent rule:

- LLM translates intent into a typed tool request.
- Deterministic engine performs the scan/backtest/alert action.
- LLM only explains the returned evidence.
- No free-form LLM price prediction is allowed to overwrite engine state.

## Phase 4 — useful TrendSpider-style extensions

### Automated chart patterns

Add deterministic detection for a small high-quality set first:

- triangle;
- wedge;
- channel;
- double top/bottom;
- head and shoulders;
- range breakout.

Each pattern should have anchors, validation rules, invalidation and replay tests. Do not ship dozens of weak patterns just to increase feature count.

### Seasonality for crypto

TrendSpider offers seasonality. For 24/7 crypto, build:

- hour-of-day returns;
- day-of-week returns;
- funding-window behavior;
- volatility by hour/day;
- volume by hour/day;
- optional outlier filtering.

Never present seasonality as a standalone entry signal.

### Market heat map / What's happening now

Crypto-native version:

- strongest engine score changes;
- OI spikes;
- funding extremes;
- volume spikes;
- confirmed trendline breaks;
- volatility expansion;
- liquidation feed when a reliable data source is available.

### Custom indicators

Only after the common rule engine is stable. Prefer a sandboxed formula/indicator API over arbitrary browser JavaScript. A Sidekick coding assistant can generate formulas, but the runtime must validate allowed operations and resource limits.

### Forward-test Strategy Bots

Start as paper-only bots using the existing Futures Demo backend:

```text
saved strategy
 -> evaluate only at configured candle close
 -> create paper order
 -> server-side fill/TP/SL/liquidation model
 -> record outcome
 -> compare forward results with backtest
```

Real brokerage/exchange execution should be a separate security and compliance project.

## Phase 5 — optional ML lab

TrendSpider now offers a machine-learning strategy lab. SpiderTrade already has calibration/walk-forward foundations, but an ML lab should only be added after Strategy Scripts, Tester and forward testing are trustworthy.

Required guardrails:

- strict train/validation/test separation;
- walk-forward validation;
- feature leakage checks;
- baseline comparison against simple deterministic rules;
- probability calibration;
- sample-size minimums;
- model/version/data hashes;
- no UI claim of predictive edge until out-of-sample evidence is sufficient.

## Features not worth copying now

For a Binance Futures-first product, deprioritize:

- US equity SEC filings;
- analyst estimates;
- dividends/splits;
- insider/government trades;
- equity options flow;
- broker aggregation.

Use the engineering budget on crypto-native market structure, derivatives data, testing and alert reliability instead.

## Official TrendSpider references used for the roadmap

- Product overview: https://trendspider.com/product/
- Charting/automated analysis: https://trendspider.com/product/analyze-and-chart-any-market-asset/
- Market Scanner: https://trendspider.com/product/find-high-quality-trading-ideas/
- Strategy/alerts/bots: https://trendspider.com/product/trade-timing-and-execution-tools/
- Sidekick: https://trendspider.com/product/sidekick-ai-trading-assistant/
- ML Quant Lab: https://trendspider.com/product/machine-learning-quant-trading-strategy-lab/
- MTFA docs: https://help.trendspider.com/kb/charting/multi-timeframe-analysis
- Smart Checklist docs: https://help.trendspider.com/kb/right-sidebar/smart-checklist-widget

## Definition of done for TrendSpider-inspired parity

SpiderTrade reaches useful parity when a user can define a setup once and then:

1. see it evaluated on the current chart;
2. scan a Futures universe for it;
3. save the matches as a dynamic watchlist;
4. backtest the same exact rule semantics;
5. attach alerts to it;
6. forward-test it in paper Futures;
7. ask Sidekick to create, run and explain all of the above.

That end-to-end consistency is more valuable than matching TrendSpider's raw feature count.
