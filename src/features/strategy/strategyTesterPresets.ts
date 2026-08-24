import { FOUR_TAB_STRATEGY_FACTS } from "./fourTabStrategyFacts";
import type { StrategyScript } from "./strategyScript";

const TESTER_FACTS = new Set<string>(Object.values(FOUR_TAB_STRATEGY_FACTS));

export const BUILT_IN_TESTER_STRATEGIES: readonly StrategyScript[] = Object.freeze([
  {
    version: 1,
    id: "tester-route-long-v1",
    name: "Tester · Route LONG hợp lệ",
    description: "Vào LONG khi Four-Tab có route actionable, confidence từ Trung bình và MTF lower/higher đầy đủ.",
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "MULTI_TIMEFRAME",
    conditions: [
      {
        id: "long-direction",
        label: "Scenario BULLISH",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
        operator: "EQ",
        value: "BULLISH",
        required: true,
      },
      {
        id: "long-route-actionable",
        label: "Route actionable",
        fact: FOUR_TAB_STRATEGY_FACTS.routeActionable,
        operator: "EQ",
        value: true,
        required: true,
      },
      {
        id: "long-confidence",
        label: "Confidence rank ≥ 2",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioConfidenceRank,
        operator: "GTE",
        value: 2,
        required: true,
      },
      {
        id: "long-lower-mtf",
        label: "Lower MTF available",
        fact: FOUR_TAB_STRATEGY_FACTS.mtfLowerAvailable,
        operator: "EQ",
        value: true,
        required: true,
      },
      {
        id: "long-higher-mtf",
        label: "Higher MTF available",
        fact: FOUR_TAB_STRATEGY_FACTS.mtfHigherAvailable,
        operator: "EQ",
        value: true,
        required: true,
      },
    ],
  },
  {
    version: 1,
    id: "tester-route-short-v1",
    name: "Tester · Route SHORT hợp lệ",
    description: "Vào SHORT khi Four-Tab có route actionable, confidence từ Trung bình và MTF lower/higher đầy đủ.",
    mode: "ALL",
    entrySide: "SHORT",
    timeframePolicy: "MULTI_TIMEFRAME",
    conditions: [
      {
        id: "short-direction",
        label: "Scenario BEARISH",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
        operator: "EQ",
        value: "BEARISH",
        required: true,
      },
      {
        id: "short-route-actionable",
        label: "Route actionable",
        fact: FOUR_TAB_STRATEGY_FACTS.routeActionable,
        operator: "EQ",
        value: true,
        required: true,
      },
      {
        id: "short-confidence",
        label: "Confidence rank ≥ 2",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioConfidenceRank,
        operator: "GTE",
        value: 2,
        required: true,
      },
      {
        id: "short-lower-mtf",
        label: "Lower MTF available",
        fact: FOUR_TAB_STRATEGY_FACTS.mtfLowerAvailable,
        operator: "EQ",
        value: true,
        required: true,
      },
      {
        id: "short-higher-mtf",
        label: "Higher MTF available",
        fact: FOUR_TAB_STRATEGY_FACTS.mtfHigherAvailable,
        operator: "EQ",
        value: true,
        required: true,
      },
    ],
  },
  {
    version: 1,
    id: "tester-exit-long-on-short-v1",
    name: "Tester · Thoát LONG khi đảo SHORT",
    description: "Thoát LONG ở open nến kế tiếp sau khi Four-Tab đóng nến xác nhận scenario BEARISH.",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [
      {
        id: "exit-long-opposite",
        label: "Scenario chuyển BEARISH",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
        operator: "EQ",
        value: "BEARISH",
        required: true,
      },
    ],
  },
  {
    version: 1,
    id: "tester-exit-short-on-long-v1",
    name: "Tester · Thoát SHORT khi đảo LONG",
    description: "Thoát SHORT ở open nến kế tiếp sau khi Four-Tab đóng nến xác nhận scenario BULLISH.",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [
      {
        id: "exit-short-opposite",
        label: "Scenario chuyển BULLISH",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
        operator: "EQ",
        value: "BULLISH",
        required: true,
      },
    ],
  },
]);

export function strategyScriptCompatibleWithFourTabTester(script: StrategyScript): boolean {
  return script.conditions.length > 0 && script.conditions.every((condition) => TESTER_FACTS.has(condition.fact));
}
