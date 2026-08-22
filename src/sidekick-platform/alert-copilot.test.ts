import { describe, expect, it } from "vitest";
import { buildAlertRuleFromMessage } from "./alert-copilot";

describe("Alert Copilot parser", () => {
  it("creates a validated bar-close rule from a natural-language request", () => {
    const rule = buildAlertRuleFromMessage("Báo khi BTCUSDT khung 4H đóng nến trên 70k và RSI > 60", "ETHUSDT", "1H");
    expect(rule).toEqual({
      symbol: "BTCUSDT",
      timeframe: "4H",
      conditions: [
        { field: "CLOSE", operator: ">", value: 70_000 },
        { field: "RSI14", operator: ">", value: 60 },
      ],
      trigger: "bar_close",
    });
  });

  it("rejects an ambiguous alert without a deterministic condition", () => {
    expect(buildAlertRuleFromMessage("Tạo alert BTC", "BTCUSDT", "4H")).toBeNull();
  });

  it("parses English symbol and close syntax used by the API contract", () => {
    expect(buildAlertRuleFromMessage("create alert BTCUSDT 4H close > 70000 and RSI > 60", "ETHUSDT", "1H")).toMatchObject({
      symbol: "BTCUSDT",
      timeframe: "4H",
      conditions: expect.arrayContaining([{ field: "CLOSE", operator: ">", value: 70_000 }]),
    });
  });
});
