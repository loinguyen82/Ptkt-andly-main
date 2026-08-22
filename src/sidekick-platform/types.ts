/**
 * Public, runtime-agnostic contracts for the SpiderTrend AI Sidekick.
 *
 * This module deliberately contains no React, Cloudflare, Supabase or engine
 * imports. It is the seam between the browser, the orchestration worker and a
 * future master specification/package.
 */

import type { SidekickWorkspaceContext } from "../sidekick/workspace-context";
import type { ScannerDsl } from "./dsl";

export const SIDEKICK_PLATFORM_VERSION = "1.0.0" as const;

export type SidekickConversationScope = "WORKSPACE" | "CHART";

export type SidekickRunStatus =
  | "QUEUED"
  | "PLANNING"
  | "EXECUTING_TOOLS"
  | "WAITING_CONFIRMATION"
  | "REASONING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type SidekickAgentName =
  | "ORCHESTRATOR"
  | "CHART_ANALYSIS"
  | "TECHNICAL"
  | "SCANNER"
  | "STRATEGY"
  | "BACKTEST"
  | "INDICATOR_BUILDER"
  | "ALERT"
  | "RESEARCH"
  | "PORTFOLIO";

export type SidekickToolPermission = "READ" | "SAFE_WRITE" | "DEMO_WRITE" | "HIGH_RISK";

export type SidekickToolName =
  | "market.getQuote"
  | "market.getCandles"
  | "market.getTickerInfo"
  | "market.getVolumeProfile"
  | "market.getOrderFlow"
  | "market.getMarketStatus"
  | "indicator.calculate"
  | "indicator.getCurrentValues"
  | "indicator.getSeries"
  | "indicator.create"
  | "indicator.update"
  | "indicator.delete"
  | "chart.getContext"
  | "chart.getVisibleRange"
  | "chart.getDrawings"
  | "chart.addDrawing"
  | "chart.highlightZone"
  | "chart.addMarker"
  | "analysis.detectTrend"
  | "analysis.detectStructure"
  | "analysis.detectSupportResistance"
  | "analysis.detectBreakout"
  | "analysis.detectDivergence"
  | "analysis.detectPatterns"
  | "scanner.create"
  | "scanner.validate"
  | "scanner.run"
  | "scanner.save"
  | "scanner.delete"
  | "strategy.create"
  | "strategy.validate"
  | "strategy.compile"
  | "strategy.save"
  | "backtest.run"
  | "backtest.getMetrics"
  | "backtest.getTrades"
  | "backtest.compare"
  | "alert.create"
  | "alert.update"
  | "alert.pause"
  | "alert.delete"
  | "alert.list"
  | "portfolio.getHoldings"
  | "portfolio.getExposure"
  | "portfolio.getPnL"
  | "portfolio.getRisk"
  | "news.getLatest"
  | "demo.placeOrder";

export interface SidekickChartUiContext {
  chartId?: string;
  symbol: string;
  timeframe: string;
  exchange: "BINANCE";
  visibleRange?: { from: number; to: number };
  indicators: readonly { type: string; period?: number; enabled?: boolean }[];
  drawings: readonly {
    id?: string;
    type: string;
    price?: number;
    from?: number;
    to?: number;
    label?: string;
  }[];
}

export interface SidekickWorkspaceContextRef {
  workspaceId: string;
  conversationScope: SidekickConversationScope;
  chartContext?: SidekickChartUiContext;
  selectedSymbol?: string;
  selectedTimeframe?: string;
  watchlistIds?: readonly string[];
  activeTab?: "MARKET" | "SCANNER" | "STRATEGY" | "BACKTEST" | "ALERTS" | "PORTFOLIO" | "SETTINGS";
  /** Bounded, corroborating engine state from the open dashboard. Server market values remain authoritative. */
  engineSnapshot?: {
    direction?: string;
    scenarioState?: string;
    scenarioDirection?: string;
    confidence?: string;
  };
  /**
   * Bounded chart data already loaded by the browser. It is used only as a
   * last-resort read fallback when a serverless region cannot reach Binance;
   * the server still validates it before putting it in the model prompt.
   */
  marketContext?: SidekickWorkspaceContext;
}

export interface SidekickEvidence {
  id: string;
  source: "MARKET" | "INDICATOR" | "ENGINE" | "BACKTEST" | "NEWS" | "PORTFOLIO" | "USER_CONTEXT";
  label: string;
  value?: unknown;
  asOf?: number;
  provenance?: string;
}

export interface SidekickActionPreview {
  id: string;
  type:
    | "SHOW_LEVEL"
    | "SHOW_ZONE"
    | "OPEN_SCANNER"
    | "ADD_MARKER"
    | "OPEN_SCANNER"
    | "OPEN_BACKTEST"
    | "OPEN_INDICATOR"
    | "SAVE_SCANNER"
    | "SAVE_STRATEGY"
    | "CREATE_ALERT"
    | "PLACE_DEMO_ORDER";
  permission: "SAFE_WRITE" | "DEMO_WRITE";
  payload: Record<string, unknown>;
  evidenceIds: readonly string[];
  expiresAt: number;
  requiresConfirmation: true;
}

export type SidekickActionDecision = "CONFIRM" | "REJECT";
export type SidekickActionStatus = "PENDING" | "CONFIRMED" | "REJECTED" | "EXPIRED";

export interface SidekickStructuredResponse {
  schemaVersion: "1.0";
  summary: string;
  sections: readonly {
    title: string;
    content: string;
    evidenceIds?: readonly string[];
  }[];
  levels?: readonly {
    type: "SUPPORT" | "RESISTANCE" | "ENTRY" | "TARGET" | "INVALIDATION";
    low: number;
    high: number;
    label?: string;
    evidenceIds?: readonly string[];
  }[];
  scanner?: {
    plan: ScannerDsl;
    direction?: "LONG" | "SHORT";
    status: "READY" | "NEEDS_SCAN" | "PARTIAL";
    unsupportedConditions: readonly string[];
    matches: readonly {
      symbol: string;
      timeframe: string;
      score: number;
      type: "LONG" | "SHORT";
      price: number;
      distancePercent: number;
      touches: number;
      confirmedReactions: number;
    }[];
  };
  evidence: readonly SidekickEvidence[];
  actions: readonly SidekickActionPreview[];
  warnings: readonly string[];
  dataAsOf?: number;
}

export interface SidekickChatRequest {
  version: typeof SIDEKICK_PLATFORM_VERSION;
  conversationId?: string;
  message: string;
  context: SidekickWorkspaceContextRef;
  history?: readonly { role: "user" | "assistant"; content: string }[];
  model?: string;
}

export interface SidekickRunCreated {
  version: typeof SIDEKICK_PLATFORM_VERSION;
  runId: string;
  conversationId: string;
  status: "QUEUED" | "COMPLETED" | "FAILED";
  streamUrl: string;
  response?: SidekickStructuredResponse;
  errorCode?: string;
}

export interface SidekickToolStartedEvent {
  event: "ai.tool.started";
  data: { runId: string; tool: SidekickToolName; callId: string };
}

export interface SidekickToolCompletedEvent {
  event: "ai.tool.completed";
  data: { runId: string; tool: SidekickToolName; callId: string; status: "COMPLETED" | "FAILED"; latencyMs: number };
}

export type SidekickStreamEvent =
  | { event: "ai.run.started"; data: { runId: string; conversationId: string; agent: SidekickAgentName } }
  | { event: "ai.agent.started"; data: { runId: string; agent: SidekickAgentName } }
  | { event: "ai.agent.completed"; data: { runId: string; agent: SidekickAgentName } }
  | SidekickToolStartedEvent
  | SidekickToolCompletedEvent
  | { event: "ai.text.delta"; data: { runId: string; delta: string } }
  | { event: "ai.action.preview"; data: { runId: string; action: SidekickActionPreview } }
  | { event: "ai.action.decided"; data: { runId: string; actionId: string; decision: SidekickActionStatus } }
  | { event: "ai.run.completed"; data: { runId: string; response: SidekickStructuredResponse } }
  | { event: "ai.run.failed"; data: { runId: string; code: string; retryable: boolean } };

export interface SidekickRunRecord {
  id: string;
  conversationId: string;
  agent: SidekickAgentName;
  status: SidekickRunStatus;
  model: string;
  startedAt: number;
  completedAt?: number;
  response?: SidekickStructuredResponse;
  errorCode?: string;
}

export interface SidekickToolCallRecord {
  id: string;
  runId: string;
  tool: SidekickToolName;
  permission: SidekickToolPermission;
  arguments: Record<string, unknown>;
  result?: unknown;
  status: "STARTED" | "COMPLETED" | "FAILED";
  latencyMs?: number;
  createdAt: number;
}
