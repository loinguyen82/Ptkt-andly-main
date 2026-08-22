import type { SidekickAgentName, SidekickWorkspaceContextRef } from "./types";

export interface SidekickIntentPlan {
  agent: SidekickAgentName;
  requiredToolFamilies: readonly string[];
  asynchronous: boolean;
}

/**
 * A deterministic first-pass router keeps cheap requests off the expensive
 * reasoning route. The LLM may refine the plan later, but it cannot bypass the
 * typed tool registry or permission policy.
 */
export function planSidekickIntent(message: string, context: SidekickWorkspaceContextRef): SidekickIntentPlan {
  const normalized = message.trim().toLocaleLowerCase("vi-VN");
  if (/(?:scanner|scan|quét|tìm những coin|giống setup)/u.test(normalized)) {
    return { agent: "SCANNER", requiredToolFamilies: ["market", "indicator", "scanner"], asynchronous: true };
  }
  if (/(?:backtest|back-test|kiểm thử|hiệu suất chiến lược)/u.test(normalized)) {
    return { agent: "BACKTEST", requiredToolFamilies: ["market", "indicator", "backtest"], asynchronous: true };
  }
  if (/(?:strategy|chiến lược|stop loss|take profit|sl|tp)/u.test(normalized)) {
    return { agent: "STRATEGY", requiredToolFamilies: ["market", "indicator", "strategy"], asynchronous: true };
  }
  // Alert intent wins over indicator terms: "báo khi RSI > 60" must create
  // an alert preview, not be misrouted to a generic technical explanation.
  if (/(?:alert|cảnh báo|báo khi|báo tao|báo tôi)/u.test(normalized)) {
    return { agent: "ALERT", requiredToolFamilies: ["market", "indicator", "alert"], asynchronous: false };
  }
  if (/(?:indicator|chỉ báo|ichimoku|rsi|macd|ema|divergence|phân kỳ)/u.test(normalized)) {
    return { agent: "TECHNICAL", requiredToolFamilies: ["market", "indicator", "analysis"], asynchronous: false };
  }
  if (/(?:portfolio|danh mục|pnl|lãi lỗ|vị thế|exposure)/u.test(normalized)) {
    return { agent: "PORTFOLIO", requiredToolFamilies: ["portfolio", "market"], asynchronous: false };
  }
  if (/(?:tin tức|tin mới|news|headline|cpi|fed|fomc|etf)/u.test(normalized)) {
    return { agent: "RESEARCH", requiredToolFamilies: ["market", "news"], asynchronous: false };
  }
  return {
    agent: context.chartContext ? "CHART_ANALYSIS" : "TECHNICAL",
    requiredToolFamilies: context.chartContext ? ["market", "indicator", "analysis", "chart"] : ["market", "indicator"],
    asynchronous: false,
  };
}
