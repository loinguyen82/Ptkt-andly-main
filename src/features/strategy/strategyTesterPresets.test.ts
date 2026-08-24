import { describe, expect, it } from "vitest";
import { BUILT_IN_SCANNER_STRATEGIES } from "./strategyScriptLibrary";
import { validateStrategyScript } from "./strategyScript";
import {
  BUILT_IN_TESTER_STRATEGIES,
  strategyScriptCompatibleWithFourTabTester,
} from "./strategyTesterPresets";

describe("Strategy Tester presets", () => {
  it("keeps tester presets valid and inside the protected Four-Tab fact domain", () => {
    for (const script of BUILT_IN_TESTER_STRATEGIES) {
      expect(validateStrategyScript(script)).toEqual([]);
      expect(strategyScriptCompatibleWithFourTabTester(script)).toBe(true);
    }
  });

  it("rejects the scanner-only built-in from historical Four-Tab replay", () => {
    expect(strategyScriptCompatibleWithFourTabTester(BUILT_IN_SCANNER_STRATEGIES[0]!)).toBe(false);
  });
});
