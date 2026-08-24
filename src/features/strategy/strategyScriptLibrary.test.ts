import { describe, expect, it } from "vitest";
import type { StrategyScript } from "./strategyScript";
import {
  BUILT_IN_SCANNER_STRATEGIES,
  loadSavedStrategyScripts,
  loadSelectedScannerStrategyId,
  loadStrategyScriptLibrary,
  resolveSelectedScannerStrategy,
  saveSelectedScannerStrategyId,
  saveStrategyScripts,
} from "./strategyScriptLibrary";

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

const savedScript: StrategyScript = {
  version: 1,
  id: "saved-long",
  name: "Saved long",
  mode: "ALL",
  entrySide: "LONG",
  timeframePolicy: "PRIMARY",
  conditions: [{
    id: "score",
    label: "Score",
    fact: "scanner.score",
    operator: "GTE",
    value: 75,
    required: true,
  }],
};

describe("strategy script library", () => {
  it("always exposes validated built-in scanner scripts", () => {
    const library = loadStrategyScriptLibrary(new MemoryStorage());
    expect(library).toHaveLength(BUILT_IN_SCANNER_STRATEGIES.length);
    expect(library.every((entry) => entry.source === "BUILT_IN")).toBe(true);
    expect(library[0]?.script.id).toBe("scanner-confirmed-reaction-v1");
  });

  it("persists valid saved scripts and keeps them separate from built-ins", () => {
    const storage = new MemoryStorage();
    saveStrategyScripts([savedScript], storage);

    expect(loadSavedStrategyScripts(storage)).toEqual([savedScript]);
    expect(loadStrategyScriptLibrary(storage).map((entry) => [entry.script.id, entry.source])).toEqual([
      ["scanner-confirmed-reaction-v1", "BUILT_IN"],
      ["saved-long", "SAVED"],
    ]);
  });

  it("drops malformed, invalid, duplicate and built-in-colliding saved scripts", () => {
    const storage = new MemoryStorage();
    storage.setItem("spidertrade-strategy-script-library-v1", JSON.stringify([
      null,
      { ...savedScript, id: "" },
      savedScript,
      { ...savedScript },
      { ...savedScript, id: "scanner-confirmed-reaction-v1" },
    ]));

    expect(loadSavedStrategyScripts(storage)).toEqual([savedScript]);
  });

  it("fails safely when saved JSON is corrupt", () => {
    const storage = new MemoryStorage();
    storage.setItem("spidertrade-strategy-script-library-v1", "{broken");
    expect(loadSavedStrategyScripts(storage)).toEqual([]);
    expect(loadStrategyScriptLibrary(storage)).toHaveLength(BUILT_IN_SCANNER_STRATEGIES.length);
  });

  it("persists scanner selection and resolves only ids in the current library", () => {
    const storage = new MemoryStorage();
    saveStrategyScripts([savedScript], storage);
    saveSelectedScannerStrategyId(savedScript.id, storage);

    const entries = loadStrategyScriptLibrary(storage);
    const selectedId = loadSelectedScannerStrategyId(storage);
    expect(selectedId).toBe(savedScript.id);
    expect(resolveSelectedScannerStrategy(entries, selectedId)).toEqual(savedScript);
    expect(resolveSelectedScannerStrategy(entries, "missing")).toBeUndefined();

    saveSelectedScannerStrategyId(undefined, storage);
    expect(loadSelectedScannerStrategyId(storage)).toBeUndefined();
  });
});
