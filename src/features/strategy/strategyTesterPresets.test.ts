import { describe, expect, it } from "vitest";
import { BUILT_IN_SCANNER_STRATEGIES } from "./strategyScriptLibrary";
import { validateStrategyScript, type StrategyScript } from "./strategyScript";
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

  it("accepts materialized MTF facts but rejects independently timeframe-scoped conditions", () => {
    const mtfPreset = BUILT_IN_TESTER_STRATEGIES.find((script) => script.timeframePolicy === "MULTI_TIMEFRAME")!;
    expect(strategyScriptCompatibleWithFourTabTester(mtfPreset)).toBe(true);

    const scoped: StrategyScript = {
      ...mtfPreset,
      id: `${mtfPreset.id}-scoped`,
      conditions: mtfPreset.conditions.map((condition, index) => index === 0
        ? { ...condition, timeframe: "4H" }
        : { ...condition }),
    };
    expect(strategyScriptCompatibleWithFourTabTester(scoped)).toBe(false);
  });
});
