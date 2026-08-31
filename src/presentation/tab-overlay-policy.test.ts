import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { ChartObjectRegistry } from "./non-invasive-layer-bridge";
import { selectTabAnnotations } from "./tab-overlay-policy";

function level(id: string, value: number): LevelCluster {
  return {
    id,
    zone: { low: value, high: value },
    members: [],
    independentSourceCount: 1,
    strengthScore: 1,
  };
}

const checkpoint = level("checkpoint", 100);
const targetX = level("target-x", 110);
const targetY = level("target-y", 120);
const targetZ = level("target-z", 130);
const invalidation = level("invalidation", 95);

const snapshot = {
  snapshotId: "focus-test",
  symbol: "BTCUSDT",
  primaryTimeframe: "4H",
  asOfCloseTime: 1,
  engineSnapshotIds: {},
  directionStructure: {
    label: "Tăng",
    direction: "BULLISH",
    reason: "test",
    protectedLevel: { low: 99, high: 100 },
    invalidation: { low: 95, high: 96 },
  },
  priceMap: { checkpoint, targetX, targetY, targetZ, invalidation, obstacleCount: 0 },
  participationLiquidity: { label: "STRONG", reason: "test", partial: false },
  decisionScenario: {
    state: "CONFIRMED",
    direction: "BULLISH",
    confidence: "Khá",
    targetX,
    invalidation,
    branches: [
      { type: "PRIMARY", direction: "BULLISH", reason: "main", checkpoint, targetX, invalidation },
      { type: "ALTERNATIVE", direction: "BEARISH", reason: "alt", checkpoint: invalidation, targetX: checkpoint, invalidation: targetX },
    ],
  },
} as FourTabAnalysisSnapshot;

const ids = (tab: "price" | "scenario", zoom: "NORMAL" | "NEAR") => selectTabAnnotations(tab, snapshot, {
  registry: new ChartObjectRegistry(),
  mobile: false,
  zoom,
}).map((item) => item.id);

describe("four-tab overlay hierarchy", () => {
  it("keeps the default price view focused on the three decision levels", () => {
    expect(ids("price", "NORMAL")).toEqual(["invalidation", "target-x", "checkpoint"]);
  });

  it("reveals farther price targets only when the user zooms in", () => {
    expect(ids("price", "NEAR")).toEqual(["invalidation", "target-x", "checkpoint", "target-y", "target-z"]);
  });

  it("keeps the alternative scenario out of the default chart and reveals it near", () => {
    const normal = ids("scenario", "NORMAL");
    expect(normal).toEqual(["invalidation", "target-x", "checkpoint"]);
    expect(normal.some((id) => id.startsWith("alternative-"))).toBe(false);

    const near = ids("scenario", "NEAR");
    expect(near).toContain("alternative-checkpoint");
    expect(near).toContain("alternative-target");
    expect(near).toContain("alternative-invalidation");
    expect(near).not.toContain("scenario-guide");
  });
});
