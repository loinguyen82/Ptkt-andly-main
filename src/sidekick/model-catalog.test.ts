// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEKICK_MODEL,
  SIDEKICK_MODEL_OPTIONS,
  SIDEKICK_MODEL_STORAGE_KEY,
  isSidekickModelId,
  loadSidekickModel,
  saveSidekickModel,
  sidekickModelOption,
} from "./model-catalog";

describe("Sidekick model catalog", () => {
  beforeEach(() => localStorage.clear());

  it("persists only a supported model and falls back safely", () => {
    saveSidekickModel("claude-sonnet-5");
    expect(loadSidekickModel()).toBe("claude-sonnet-5");
    expect(isSidekickModelId("claude-sonnet-5")).toBe(true);

    localStorage.setItem(SIDEKICK_MODEL_STORAGE_KEY, "invented-model");
    expect(loadSidekickModel()).toBe(DEFAULT_SIDEKICK_MODEL);
    expect(isSidekickModelId("invented-model")).toBe(false);
  });

  it("does not keep the slow model that older releases saved as their default", () => {
    localStorage.setItem("spidertrend-sidekick-model-v1", "kimi-k2.6");

    expect(loadSidekickModel()).toBe("deepseek-v4-flash");
  });

  it("contains the current documented VietAPI model families", () => {
    const ids = SIDEKICK_MODEL_OPTIONS.map((option) => option.id);

    expect(ids).toEqual(expect.arrayContaining([
      "deepseek-v4-flash",
      "glm-5.2",
      "kimi-2.7",
      "gpt-5.6-sol",
      "gpt-5.6-terra",
      "gpt-5.6-luna",
      "claude-sonnet-5",
      "claude-opus-5-thinking",
    ]));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("does not persist an unsupported runtime value and displays the real default as fallback", () => {
    saveSidekickModel("claude-sonnet-5");
    saveSidekickModel("invented-model" as never);

    expect(loadSidekickModel()).toBe("claude-sonnet-5");
    expect(sidekickModelOption("invented-model").id).toBe(DEFAULT_SIDEKICK_MODEL);
  });
});
