import { describe, expect, it } from "vitest";
import { ConfirmedAlertStore, confirmedAlert } from "./confirmed-alert";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

const level = { id: "level", zone: { low: 100, high: 100 }, members: [], independentSourceCount: 1, strengthScore: 1 };
const targetX = { ...level, id: "target", zone: { low: 110, high: 110 } };
const invalidation = { ...level, id: "invalid", zone: { low: 90, high: 90 } };
const fullCoverage: NonNullable<FourTabAnalysisSnapshot["dataCoverage"]> = {
  availableTimeframes: ["15M", "1H", "1D"],
  missingTimeframes: [],
  sourceCutoffs: { "15M": 10, "1H": 10, "1D": 10 },
  mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
  label: "ĐẦY ĐỦ",
};
const snapshot = (state: FourTabAnalysisSnapshot["decisionScenario"]["state"], confirmedAt?: number): FourTabAnalysisSnapshot => ({ snapshotId: "snapshot", symbol: "BTCUSDT", primaryTimeframe: "1H", asOfCloseTime: confirmedAt ?? 10, engineSnapshotIds: {}, dataCoverage: fullCoverage, directionStructure: { label: "trend", direction: "BULLISH", reason: "x" }, priceMap: { checkpoint: level, invalidation: { ...level, id: "invalid" } }, participationLiquidity: { label: "x", reason: "x", partial: false }, decisionScenario: { state, direction: "BULLISH", confidence: "Khá", confirmedAt, branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "x", checkpoint: level, invalidation: { ...level, id: "invalid" } }], trigger: "x", invalidation: { ...level, id: "invalid" } } });

const actionableSnapshot = (state: FourTabAnalysisSnapshot["decisionScenario"]["state"], confirmedAt?: number): FourTabAnalysisSnapshot => {
  const base = snapshot(state, confirmedAt);
  return {
    ...base,
    priceMap: { ...base.priceMap, targetX, invalidation },
    decisionScenario: {
      ...base.decisionScenario,
      targetX,
      invalidation,
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "x", checkpoint: level, targetX, invalidation }],
    },
  };
};

describe("CONFIRMED_ONLY in-app alerts", () => {
  it("emits only actionable confirmed scenarios", () => {
    expect(confirmedAlert(actionableSnapshot("FORMING"))).toBeNull();
    expect(confirmedAlert(actionableSnapshot("CONFIRMED"))).toBeNull();
    expect(confirmedAlert(actionableSnapshot("CONFIRMED", 10))?.confirmedAt).toBe(10);
  });
  it("deduplicates each confirmed lifecycle", () => {
    const store = new ConfirmedAlertStore(); const event = actionableSnapshot("CONFIRMED", 10);
    expect(store.evaluate(event)?.id).toBeDefined();
    expect(store.evaluate(event)).toBeNull();
    expect(store.evaluate({ ...event, asOfCloseTime: 11, dataCoverage: { ...event.dataCoverage!, sourceCutoffs: { "15M": 11, "1H": 11, "1D": 11 } }, decisionScenario: { ...event.decisionScenario, confirmedAt: 11 } })?.id).toBeDefined();
  });
  it("suppresses a confirmation without an actionable target", () => {
    const event = actionableSnapshot("CONFIRMED", 10);
    expect(confirmedAlert({
      ...event,
      priceMap: { ...event.priceMap, targetX: undefined },
      decisionScenario: {
        ...event.decisionScenario,
        targetX: undefined,
        branches: [{ ...event.decisionScenario.branches![0], targetX: undefined }],
      },
    })).toBeNull();
  });
  it("suppresses partial MTF coverage even when the primary route is valid", () => {
    const event = actionableSnapshot("CONFIRMED", 10);
    expect(confirmedAlert({
      ...event,
      dataCoverage: {
        availableTimeframes: ["1H", "1D"],
        missingTimeframes: ["15M"],
        sourceCutoffs: { "1H": 10, "1D": 10 },
        mtfContext: { lowerTiming: "MISSING", higherRegime: "AVAILABLE", counterTrend: false },
        label: "KHÁ ĐẦY ĐỦ",
      },
    })).toBeNull();
  });
  it("suppresses confirmations that are newer than the published snapshot", () => expect(confirmedAlert({ ...actionableSnapshot("CONFIRMED", 10), asOfCloseTime: 9 })).toBeNull());
});
