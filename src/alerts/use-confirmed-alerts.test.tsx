// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useConfirmedAlerts } from "./use-confirmed-alerts";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

const level = { id: "checkpoint", zone: { low: 100, high: 100 }, members: [], independentSourceCount: 1, strengthScore: 1 };
const invalidation = { ...level, id: "invalidation" };
const targetX = { ...level, id: "target", zone: { low: 110, high: 110 } };
const actionableInvalidation = { ...level, id: "actionable-invalidation", zone: { low: 90, high: 90 } };

function snapshot(state: FourTabAnalysisSnapshot["decisionScenario"]["state"], confirmedAt?: number, snapshotId = "snapshot-1"): FourTabAnalysisSnapshot {
  return {
    snapshotId,
    symbol: "BTCUSDT",
    primaryTimeframe: "1H",
    asOfCloseTime: confirmedAt ?? 10,
    engineSnapshotIds: {},
    directionStructure: { label: "trend", direction: "BULLISH", reason: "TREND_UP" },
    priceMap: { checkpoint: level, invalidation },
    participationLiquidity: { label: "MODERATE", reason: "volume", partial: false },
    decisionScenario: { state, direction: "BULLISH", confidence: "Khá", confirmedAt, branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "structure", checkpoint: level, invalidation }], trigger: "close above", invalidation },
  };
}

function actionableSnapshot(...args: Parameters<typeof snapshot>): FourTabAnalysisSnapshot {
  const base = snapshot(...args);
  return {
    ...base,
    priceMap: { ...base.priceMap, targetX, invalidation: actionableInvalidation },
    decisionScenario: {
      ...base.decisionScenario,
      targetX,
      invalidation: actionableInvalidation,
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "structure", checkpoint: level, targetX, invalidation: actionableInvalidation }],
    },
  };
}

describe("useConfirmedAlerts lifecycle", () => {
  beforeEach(() => localStorage.clear());

  it("stays silent until the scenario lifecycle is confirmed", () => {
    const { result, rerender } = renderHook((props: { snapshot: FourTabAnalysisSnapshot }) => useConfirmedAlerts(props.snapshot), { initialProps: { snapshot: actionableSnapshot("WATCH") } });
    expect(result.current).toHaveLength(0);
    rerender({ snapshot: actionableSnapshot("FORMING") });
    expect(result.current).toHaveLength(0);
  });

  it("emits exactly one alert per confirmed lifecycle", () => {
    const confirmed = actionableSnapshot("CONFIRMED", 10);
    const { result, rerender } = renderHook((props: { snapshot: FourTabAnalysisSnapshot }) => useConfirmedAlerts(props.snapshot), { initialProps: { snapshot: confirmed } });
    expect(result.current).toHaveLength(1);
    expect(result.current[0].confirmedAt).toBe(10);
    rerender({ snapshot: actionableSnapshot("CONFIRMED", 10, "snapshot-2") });
    expect(result.current).toHaveLength(1);
    rerender({ snapshot: actionableSnapshot("CONFIRMED", 20, "snapshot-3") });
    expect(result.current).toHaveLength(2);
  });

  it("persists emitted alerts across remounts without re-emitting", () => {
    const confirmed = actionableSnapshot("CONFIRMED", 10);
    renderHook(() => useConfirmedAlerts(confirmed));
    const { result } = renderHook(() => useConfirmedAlerts(confirmed));
    expect(result.current).toHaveLength(1);
  });

  it("suppresses alerts when MTF coverage is missing", () => {
    const snapshot = actionableSnapshot;
    const blocked: FourTabAnalysisSnapshot = { ...snapshot("CONFIRMED", 10), dataCoverage: { availableTimeframes: [], missingTimeframes: ["4H"], label: "THIẾU DỮ LIỆU" } };
    const { result } = renderHook(() => useConfirmedAlerts(blocked));
    expect(result.current).toHaveLength(0);
  });

  it("does not show persisted alerts from another market or timeframe", () => {
    const confirmed = actionableSnapshot("CONFIRMED", 10);
    const { result, rerender } = renderHook((props: { snapshot: FourTabAnalysisSnapshot }) => useConfirmedAlerts(props.snapshot), { initialProps: { snapshot: confirmed } });
    expect(result.current).toHaveLength(1);

    rerender({ snapshot: { ...actionableSnapshot("WATCH"), symbol: "ETHUSDT" } });
    expect(result.current).toHaveLength(0);
    rerender({ snapshot: { ...actionableSnapshot("WATCH"), primaryTimeframe: "4H" } });
    expect(result.current).toHaveLength(0);
  });
});
