import { describe, expect, it } from "vitest";
import { normalizeSidekickContext, planSidekickIntent } from "./index";
import { verifySidekickResponse } from "./response";
import type { SidekickStructuredResponse } from "./types";

const context = {
  workspaceId: "ws-demo",
  conversationScope: "CHART" as const,
  chartContext: {
    symbol: "btcusdt",
    timeframe: "4h",
    exchange: "BINANCE" as const,
    indicators: [{ type: "Ichimoku", period: 9 }],
    drawings: [],
  },
};

describe("Sidekick platform runtime contracts", () => {
  it("normalizes client context but keeps it bounded and structured", () => {
    expect(normalizeSidekickContext(context).chartContext?.symbol).toBe("BTCUSDT");
    expect(() => normalizeSidekickContext({ ...context, chartContext: { ...context.chartContext, drawings: Array.from({ length: 65 }, () => ({ type: "line" })) } })).toThrow();
  });

  it("routes questions to the appropriate agent family", () => {
    expect(planSidekickIntent("Tìm coin giống setup BTC", context).agent).toBe("SCANNER");
    expect(planSidekickIntent("Ichimoku đang nói gì?", context).agent).toBe("TECHNICAL");
    expect(planSidekickIntent("Báo khi RSI > 60", context).agent).toBe("ALERT");
    expect(planSidekickIntent("Tin tức mới nhất", context).agent).toBe("RESEARCH");
  });

  it("rejects an ungrounded numeric answer", () => {
    const response: SidekickStructuredResponse = {
      schemaVersion: "1.0",
      summary: "Giá 70000 đang ở vùng theo dõi.",
      sections: [{ title: "Trend", content: "RSI đang ở 64." }],
      evidence: [{ id: "price", source: "MARKET", label: "Price", value: 68125 }],
      actions: [],
      warnings: [],
    };
    expect(verifySidekickResponse(response)).toEqual({ ok: false, reason: "UNGROUNDED_NUMERIC_CLAIM" });
  });
});
