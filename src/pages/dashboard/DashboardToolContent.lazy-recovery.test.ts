import { describe, expect, it } from "vitest";
import { isDynamicImportChunkError } from "./DashboardToolContent";

describe("settings lazy chunk recovery", () => {
  it("recognizes stale dynamic-import failures from common browsers", () => {
    expect(isDynamicImportChunkError(new TypeError("Failed to fetch dynamically imported module: /assets/SettingsTab-old.js"))).toBe(true);
    expect(isDynamicImportChunkError(new Error("Importing a module script failed."))).toBe(true);
    expect(isDynamicImportChunkError(new Error("error loading dynamically imported module"))).toBe(true);
    expect(isDynamicImportChunkError(new Error("ChunkLoadError: Loading chunk 42 failed"))).toBe(true);
  });

  it("does not turn real render or application errors into reloads", () => {
    expect(isDynamicImportChunkError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isDynamicImportChunkError(new Error("Pivot calculation failed"))).toBe(false);
  });
});
