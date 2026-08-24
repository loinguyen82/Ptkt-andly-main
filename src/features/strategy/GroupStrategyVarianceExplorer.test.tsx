// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { StrategyTesterResult } from "./strategyTester";
import GroupStrategyVarianceExplorer from "./GroupStrategyVarianceExplorer";
import {
  clearStrategyTesterSessionCohort,
  recordStrategyTesterSessionRun,
} from "./strategyTesterSession";

function result(
  symbol: string,
  totalTrades: number,
  wins: number,
  netReturn: number,
  maxDrawdown: number,
): StrategyTesterResult {
  const losses = totalTrades - wins;
  return {
    testerId: `tester-${symbol}`,
    strategyConfigHash: "config-a",
    symbol,
    timeframe: "4H",
    direction: "LONG",
    entryScriptHash: "entry-a",
    exitScriptHash: "exit-a",
    dataHash: `data-${symbol}`,
    trades: Array.from({ length: totalTrades }, (_, index) => ({
      direction: "LONG" as const,
      signalCutoff: 100 + index * 10,
      entryTime: 101 + index * 10,
      entryPrice: 100,
      exitTime: 105 + index * 10,
      exitPrice: index < wins ? 101 : 99,
      exitReason: "MAX_BARS" as const,
      barsHeld: 1,
      grossReturn: index < wins ? 0.01 : -0.01,
      netReturn: index < wins ? 0.01 : -0.01,
      pnl: index < wins ? 100 : -100,
      entryEvaluationId: `entry-${symbol}-${index}`,
    })),
    totalTrades,
    wins,
    losses,
    winRate: totalTrades > 0 ? wins / totalTrades : 0,
    grossReturn: netReturn,
    netReturn,
    endingEquity: 10_000 * (1 + netReturn),
    maxDrawdown,
    evaluatedCutoffs: 100,
    skippedEntrySignalsWithoutNextBar: 0,
  };
}

afterEach(() => {
  cleanup();
  clearStrategyTesterSessionCohort();
});

describe("GroupStrategyVarianceExplorer", () => {
  it("reacts to completed comparable runs and clears the active cohort", () => {
    render(<GroupStrategyVarianceExplorer />);
    expect(screen.getByText(/Chạy Strategy Tester ít nhất một lần/)).toBeTruthy();

    act(() => {
      recordStrategyTesterSessionRun({
        result: result("BTCUSDT", 10, 6, 0.10, 0.08),
        requestedBars: 300,
        testWindowPercent: 30,
        recordedAt: 1,
      });
      recordStrategyTesterSessionRun({
        result: result("ETHUSDT", 5, 2, -0.04, 0.14),
        requestedBars: 300,
        testWindowPercent: 30,
        recordedAt: 2,
      });
    });

    expect(screen.getByText("2 members")).toBeTruthy();
    expect(screen.getByText("BTCUSDT")).toBeTruthy();
    expect(screen.getByText("ETHUSDT")).toBeTruthy();
    expect(screen.getByText("53.3%")).toBeTruthy();
    expect(screen.getAllByText("14.0%")).toHaveLength(2);
    expect(screen.getByText(/300 bars · test window 30%/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Xóa cohort" }));
    expect(screen.getByText(/Chạy Strategy Tester ít nhất một lần/)).toBeTruthy();
    expect(screen.queryByText("BTCUSDT")).toBeNull();
  });
});