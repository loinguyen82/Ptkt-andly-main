import { describe, expect, it } from "vitest";
import { evaluateStrategyScript, type StrategyScript } from "./strategyScript";

const context = { symbol: "BTCUSDT", timeframe: "1H", candleCutoff: 1_800_000, snapshotIds: ["snapshot"] };
const scoreScript: StrategyScript = {
  version: 1,
  id: "score-only",
  name: "Score only",
  mode: "ALL",
  entrySide: "BOTH",
  timeframePolicy: "PRIMARY",
  conditions: [{ id: "score", label: "Score", fact: "score", operator: "GTE", value: 70 }],
};

describe("Strategy Script boundary fact fingerprints", () => {
  it("does not change legacy factsHash when unreferenced boundary facts are added", () => {
    const baseline = evaluateStrategyScript(scoreScript, { score: 80, other: "stable" }, context);
    const extended = evaluateStrategyScript(scoreScript, {
      score: 80,
      other: "stable",
      "boundary.checkpoint.state": "REJECTED",
      "boundary.checkpoint.touchCount": 2,
    }, context);

    expect(extended.factsHash).toBe(baseline.factsHash);
    expect(extended.evaluationId).toBe(baseline.evaluationId);
  });

  it("includes a boundary fact in provenance when the script references it", () => {
    const boundaryScript: StrategyScript = {
      ...scoreScript,
      id: "boundary",
      conditions: [{
        id: "reaction",
        label: "Rejected",
        fact: "boundary.checkpoint.state",
        operator: "EQ",
        value: "REJECTED",
      }],
    };
    const rejected = evaluateStrategyScript(boundaryScript, { "boundary.checkpoint.state": "REJECTED" }, context);
    const touched = evaluateStrategyScript(boundaryScript, { "boundary.checkpoint.state": "TOUCHED" }, context);

    expect(rejected.ready).toBe(true);
    expect(touched.ready).toBe(false);
    expect(rejected.factsHash).not.toBe(touched.factsHash);
  });
});
