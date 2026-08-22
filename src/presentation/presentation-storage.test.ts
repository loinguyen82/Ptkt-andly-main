// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { DEFAULT_PRESENTATION_SETTINGS } from "./presentation-settings";
import { loadAnalysisSources, loadPresentationSettings } from "./presentation-storage";

describe("presentation storage validation", () => {
  beforeEach(() => localStorage.clear());

  it("keeps valid source booleans and rejects malformed fields", () => {
    localStorage.setItem("spidertrend-analysis-sources-v2", JSON.stringify({ fib: false, pivot: "no", unknown: true }));
    expect(loadAnalysisSources(DEFAULT_ANALYSIS_SOURCE_SETTINGS)).toEqual({ ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, fib: false });
  });

  it("never restores an invalid mode or disables pin/lock preservation", () => {
    localStorage.setItem("spidertrend-presentation-v2", JSON.stringify({ mode: "BROKEN", preserveUserPinnedObjects: false, preserveUserLockedObjects: false, temporaryReferenceWhenLayerHidden: false }));
    expect(loadPresentationSettings(DEFAULT_PRESENTATION_SETTINGS)).toEqual({ ...DEFAULT_PRESENTATION_SETTINGS, temporaryReferenceWhenLayerHidden: false });
  });
});
