// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { createMarketSeriesKey, marketDataStore } from "@/features/market/market-data-store";
import { loadArmedStrategyScriptAlerts } from "@/alerts/strategy-script-alert";
import { FOUR_TAB_STRATEGY_FACTS } from "./fourTabStrategyFacts";
import { saveStrategyScripts } from "./strategyScriptLibrary";
import type { StrategyScript } from "./strategyScript";
import SmartChecklistStrategyPanel from "./SmartChecklistStrategyPanel";

function cluster(id: string, low: number, high: number): LevelCluster {
  return { id, zone: { low, high }, members: [], independentSourceCount: 2, strengthScore: 0.8 };
}

function snapshot(): FourTabAnalysisSnapshot {
  return {
    snapshotId: "snapshot",
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 1_000,
    engineSnapshotIds: { STRUCTURE: "structure-1" },
    dataCoverage: {
      availableTimeframes: ["1H", "4H", "1D"],
      missingTimeframes: [],
      sourceCutoffs: { "1H": 900, "4H": 1_000, "1D": 800 },
      mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: {
      label: "Bullish",
      direction: "BULLISH",
      reason: "BOS confirmed",
      latestEvent: "BOS_CONFIRMED",
    },
    priceMap: {
      checkpoint: cluster("entry", 100, 101),
      targetX: cluster("target", 110, 111),
      invalidation: cluster("stop", 95, 96),
    },
    participationLiquidity: { label: "STRONG", reason: "volume", partial: false },
    decisionScenario: { state: "CONFIRMED", direction: "BULLISH", confidence: "Khá" },
  };
}

function fourTabScript(name = "Checklist Bullish"): StrategyScript {
  return {
    version: 1,
    id: "checklist-bullish-v1",
    name,
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "PRIMARY",
    conditions: [
      { id: "direction", label: "Scenario bullish", fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection, operator: "EQ", value: "BULLISH", required: true },
      { id: "close", label: "Closed price above 100", fact: FOUR_TAB_STRATEGY_FACTS.close, operator: "GT", value: 100, required: true },
    ],
  };
}

function scannerScript(): StrategyScript {
  return {
    version: 1,
    id: "scanner-custom-v1",
    name: "Scanner custom",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [{ id: "scanner", label: "Scanner fact", fact: "scanner.score", operator: "GTE", value: 70, required: true }],
  };
}

function seedClosedCandle() {
  marketDataStore.mergeClosed(createMarketSeriesKey("BTCUSDT", "4h"), [
    { openTime: 1, closeTime: 1_000, open: 100, high: 105, low: 99, close: 103, volume: 10, isClosed: true },
  ]);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  marketDataStore.reset();
});

describe("SmartChecklistStrategyPanel", () => {
  it("loads only saved Four-Tab scripts and evaluates them at the exact closed cutoff", () => {
    saveStrategyScripts([fourTabScript(), scannerScript()]);
    seedClosedCandle();
    render(<SmartChecklistStrategyPanel snapshot={snapshot()} />);

    const selector = screen.getByRole("combobox", { name: "Saved Strategy Script cho Smart Checklist" });
    expect(screen.getByRole("option", { name: "Checklist Bullish" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Scanner custom" })).toBeNull();

    fireEvent.change(selector, { target: { value: "checklist-bullish-v1" } });
    expect(screen.getByText("MATCH")).toBeTruthy();
    expect(screen.getByText("2/2")).toBeTruthy();
    expect(screen.getByText(/close 103/)).toBeTruthy();
    expect(screen.getByText(/cutoff 1000/)).toBeTruthy();
  });

  it("fails closed when the exact primary closed candle is absent", () => {
    saveStrategyScripts([fourTabScript()]);
    marketDataStore.mergeClosed(createMarketSeriesKey("BTCUSDT", "4h"), [
      { openTime: 1, closeTime: 999, open: 100, high: 105, low: 99, close: 103, volume: 10, isClosed: true },
    ]);
    render(<SmartChecklistStrategyPanel snapshot={snapshot()} />);

    fireEvent.change(screen.getByRole("combobox", { name: "Saved Strategy Script cho Smart Checklist" }), {
      target: { value: "checklist-bullish-v1" },
    });
    expect(screen.getByText(/không dùng giá live hoặc candle lân cận/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Bật alert" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("MATCH")).toBeNull();
  });

  it("refreshes the selected saved script after library edits and clears it after deletion", () => {
    saveStrategyScripts([fourTabScript()]);
    seedClosedCandle();
    render(<SmartChecklistStrategyPanel snapshot={snapshot()} />);
    const selector = screen.getByRole("combobox", { name: "Saved Strategy Script cho Smart Checklist" });
    fireEvent.change(selector, { target: { value: "checklist-bullish-v1" } });
    expect(screen.getByText("MATCH")).toBeTruthy();

    act(() => {
      saveStrategyScripts([{
        ...fourTabScript("Checklist Bearish"),
        conditions: [{ id: "direction", label: "Scenario bearish", fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection, operator: "EQ", value: "BEARISH", required: true }],
      }]);
    });
    expect(screen.getByRole("option", { name: "Checklist Bearish" })).toBeTruthy();
    expect(screen.getByText("NO MATCH")).toBeTruthy();

    act(() => saveStrategyScripts([]));
    expect((selector as HTMLSelectElement).value).toBe("");
    expect(screen.queryByText("NO MATCH")).toBeNull();
    expect(screen.getByText(/Chưa có saved script tương thích Four-Tab/)).toBeTruthy();
  });

  it("arms an immutable script snapshot and keeps it manageable after the library entry changes or is deleted", () => {
    saveStrategyScripts([fourTabScript()]);
    seedClosedCandle();
    render(<SmartChecklistStrategyPanel snapshot={snapshot()} />);
    const selector = screen.getByRole("combobox", { name: "Saved Strategy Script cho Smart Checklist" });
    fireEvent.change(selector, { target: { value: "checklist-bullish-v1" } });

    fireEvent.click(screen.getByRole("button", { name: "Bật alert" }));
    expect(loadArmedStrategyScriptAlerts()).toHaveLength(1);
    expect(loadArmedStrategyScriptAlerts()[0].script.name).toBe("Checklist Bullish");
    expect(screen.getByText(/Đang bật · chỉ phát/)).toBeTruthy();

    act(() => {
      saveStrategyScripts([{
        ...fourTabScript("Checklist Bearish"),
        conditions: [{ id: "direction", label: "Scenario bearish", fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection, operator: "EQ", value: "BEARISH", required: true }],
      }]);
    });
    expect(loadArmedStrategyScriptAlerts()[0].script.name).toBe("Checklist Bullish");
    expect(screen.getByRole("button", { name: "Cập nhật alert" })).toBeTruthy();
    expect(screen.getByText(/snapshot script đã arm trước đó/)).toBeTruthy();

    act(() => saveStrategyScripts([]));
    expect((selector as HTMLSelectElement).value).toBe("");
    expect(screen.getByText("Checklist Bullish")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tắt alert Checklist Bullish" }));
    expect(loadArmedStrategyScriptAlerts()).toEqual([]);
  });
});
