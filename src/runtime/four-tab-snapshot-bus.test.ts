import { afterEach, describe, expect, it, vi } from "vitest";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import {
  clearFourTabRuntimeSnapshot,
  currentFourTabRuntimeSnapshot,
  publishFourTabRuntimeSnapshot,
  subscribeFourTabRuntimeSnapshot,
} from "./four-tab-snapshot-bus";

function snapshot(id: string): FourTabAnalysisSnapshot {
  return { snapshotId: id } as FourTabAnalysisSnapshot;
}

afterEach(() => clearFourTabRuntimeSnapshot());

describe("Four-Tab runtime snapshot bus", () => {
  it("publishes the latest snapshot and notifies subscribers once per reference", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeFourTabRuntimeSnapshot(listener);
    const first = snapshot("first");
    const second = snapshot("second");

    publishFourTabRuntimeSnapshot(first);
    publishFourTabRuntimeSnapshot(first);
    publishFourTabRuntimeSnapshot(second);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(currentFourTabRuntimeSnapshot()).toBe(second);
    unsubscribe();
  });

  it("clears the current snapshot for test/runtime reset support", () => {
    publishFourTabRuntimeSnapshot(snapshot("first"));
    expect(currentFourTabRuntimeSnapshot()).not.toBeNull();
    clearFourTabRuntimeSnapshot();
    expect(currentFourTabRuntimeSnapshot()).toBeNull();
  });
});
