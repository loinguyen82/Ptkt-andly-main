import { afterEach, describe, expect, it } from "vitest";
import type { StrategyTesterResult } from "./strategyTester";
import {
  clearStrategyTesterSessionCohort,
  recordStrategyTesterSessionRun,
  strategyTesterCohortKey,
  strategyTesterSessionSnapshot,
} from "./strategyTesterSession";

function result(symbol: string, timeframe: string, config = "config-a", tester = `tester-${symbol}-${timeframe}`): StrategyTesterResult {
  return {
    testerId: tester,
    strategyConfigHash: config,
    symbol,
    timeframe,
    direction: "LONG",
    entryScriptHash: "entry-a",
    exitScriptHash: "exit-a",
    dataHash: `data-${symbol}-${timeframe}`,
    trades: [],
    totalTrades: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    grossReturn: 0,
    netReturn: 0,
    endingEquity: 10_000,
    maxDrawdown: 0,
    evaluatedCutoffs: 100,
    skippedEntrySignalsWithoutNextBar: 0,
  };
}

afterEach(() => clearStrategyTesterSessionCohort());

describe("Strategy Tester session cohorts", () => {
  it("groups different symbols when strategy config and replay policy match", () => {
    const btc = recordStrategyTesterSessionRun({ result: result("BTCUSDT", "4H"), requestedBars: 300, testWindowPercent: 30, recordedAt: 1 });
    const eth = recordStrategyTesterSessionRun({ result: result("ETHUSDT", "4H"), requestedBars: 300, testWindowPercent: 30, recordedAt: 2 });

    expect(eth.cohortKey).toBe(btc.cohortKey);
    expect(strategyTesterSessionSnapshot().runs).toHaveLength(2);
    expect(strategyTesterSessionSnapshot().latestCohortKey).toBe(btc.cohortKey);
  });

  it("separates data depth and test-window policy even with the same strategy config", () => {
    const base = strategyTesterCohortKey({ strategyConfigHash: "config-a", requestedBars: 300, testWindowPercent: 30 });
    const deeper = strategyTesterCohortKey({ strategyConfigHash: "config-a", requestedBars: 500, testWindowPercent: 30 });
    const wider = strategyTesterCohortKey({ strategyConfigHash: "config-a", requestedBars: 300, testWindowPercent: 50 });

    expect(deeper).not.toBe(base);
    expect(wider).not.toBe(base);
  });

  it("replaces a rerun of the same symbol/timeframe inside one cohort", () => {
    recordStrategyTesterSessionRun({ result: result("BTCUSDT", "4H", "config-a", "tester-old"), requestedBars: 300, testWindowPercent: 30, recordedAt: 1 });
    recordStrategyTesterSessionRun({ result: result("BTCUSDT", "4H", "config-a", "tester-new"), requestedBars: 300, testWindowPercent: 30, recordedAt: 2 });

    const snapshot = strategyTesterSessionSnapshot();
    expect(snapshot.runs).toHaveLength(1);
    expect(snapshot.runs[0]?.result.testerId).toBe("tester-new");
  });

  it("can clear one cohort without deleting other replay policies", () => {
    const first = recordStrategyTesterSessionRun({ result: result("BTCUSDT", "4H"), requestedBars: 300, testWindowPercent: 30, recordedAt: 1 });
    const second = recordStrategyTesterSessionRun({ result: result("BTCUSDT", "4H"), requestedBars: 500, testWindowPercent: 30, recordedAt: 2 });
    expect(first.cohortKey).not.toBe(second.cohortKey);

    clearStrategyTesterSessionCohort(second.cohortKey);
    const snapshot = strategyTesterSessionSnapshot();
    expect(snapshot.runs).toHaveLength(1);
    expect(snapshot.runs[0]?.cohortKey).toBe(first.cohortKey);
    expect(snapshot.latestCohortKey).toBe(first.cohortKey);
  });
});
