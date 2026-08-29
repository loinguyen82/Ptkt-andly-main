import { describe, expect, it } from "vitest";
import type { StrategyScript } from "./strategyScript";
import {
  BUILT_IN_SCANNER_STRATEGIES,
  cloneStrategyScriptForSave,
  deleteSavedStrategyScript,
  importSavedStrategyScript,
  loadSavedStrategyScripts,
  loadSelectedScannerStrategyId,
  loadStrategyScriptLibrary,
  resolveSelectedScannerStrategy,
  saveSelectedScannerStrategyId,
  saveStrategyScripts,
  suggestStrategyScriptId,
  upsertSavedStrategyScript,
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
    expect(library.map((entry) => entry.script.id)).toEqual([
      "scanner-confirmed-reaction-v1",
      "scanner-mtf-long-1h-4h-v1",
      "scanner-mtf-short-1h-4h-v1",
    ]);
  });

  it("persists valid saved scripts and keeps them separate from built-ins", () => {
    const storage = new MemoryStorage();
    saveStrategyScripts([savedScript], storage);

    expect(loadSavedStrategyScripts(storage)).toEqual([savedScript]);
    expect(loadStrategyScriptLibrary(storage).map((entry) => [entry.script.id, entry.source])).toEqual([
      ["scanner-confirmed-reaction-v1", "BUILT_IN"],
      ["scanner-mtf-long-1h-4h-v1", "BUILT_IN"],
      ["scanner-mtf-short-1h-4h-v1", "BUILT_IN"],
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

  it("upserts an edited saved script but rejects duplicate and built-in ids", () => {
    const storage = new MemoryStorage();
    saveStrategyScripts([savedScript, { ...savedScript, id: "saved-short", name: "Saved short", entrySide: "SHORT" }], storage);

    const edited = { ...savedScript, id: "saved-long-v2", name: "Saved long v2" };
    expect(upsertSavedStrategyScript(edited, "saved-long", storage)).toMatchObject({ ok: true, script: edited });
    expect(loadSavedStrategyScripts(storage).map((script) => script.id).sort()).toEqual(["saved-long-v2", "saved-short"]);

    expect(upsertSavedStrategyScript({ ...edited, id: "saved-short" }, "saved-long-v2", storage)).toMatchObject({
      ok: false,
      issues: ["DUPLICATE_SCRIPT_ID"],
    });
    expect(upsertSavedStrategyScript({ ...edited, id: BUILT_IN_SCANNER_STRATEGIES[0]!.id }, "saved-long-v2", storage)).toMatchObject({
      ok: false,
      issues: ["BUILT_IN_ID_COLLISION"],
    });
  });

  it("creates deterministic collision-safe ids and clones built-in scripts as editable saved copies", () => {
    const storage = new MemoryStorage();
    expect(suggestStrategyScriptId("Phản ứng đã xác nhận", storage)).toBe("phan-ung-a-xac-nhan-v1");

    const first = cloneStrategyScriptForSave(BUILT_IN_SCANNER_STRATEGIES[0]!, storage);
    expect(first.ok).toBe(true);
    expect(first.script?.name).toContain("bản sao");
    expect(first.script?.id).not.toBe(BUILT_IN_SCANNER_STRATEGIES[0]!.id);

    const second = cloneStrategyScriptForSave(BUILT_IN_SCANNER_STRATEGIES[0]!, storage);
    expect(second.ok).toBe(true);
    expect(second.script?.id).not.toBe(first.script?.id);
    expect(loadSavedStrategyScripts(storage)).toHaveLength(2);
  });

  it("imports one validated V1 script and reports invalid JSON without mutating the library", () => {
    const storage = new MemoryStorage();
    expect(importSavedStrategyScript(JSON.stringify(savedScript), storage)).toMatchObject({ ok: true, script: savedScript });
    expect(importSavedStrategyScript("{broken", storage)).toEqual({ ok: false, issues: ["INVALID_JSON"] });
    expect(importSavedStrategyScript("[]", storage)).toEqual({ ok: false, issues: ["SCRIPT_OBJECT_REQUIRED"] });
    expect(loadSavedStrategyScripts(storage)).toEqual([savedScript]);
  });

  it("deletes only saved scripts and clears a selected script that no longer exists", () => {
    const storage = new MemoryStorage();
    saveStrategyScripts([savedScript], storage);
    saveSelectedScannerStrategyId(savedScript.id, storage);

    expect(deleteSavedStrategyScript(BUILT_IN_SCANNER_STRATEGIES[0]!.id, storage)).toBe(false);
    expect(deleteSavedStrategyScript(savedScript.id, storage)).toBe(true);
    expect(loadSavedStrategyScripts(storage)).toEqual([]);
    expect(loadSelectedScannerStrategyId(storage)).toBeUndefined();
  });
});
