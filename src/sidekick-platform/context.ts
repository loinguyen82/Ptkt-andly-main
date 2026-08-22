import { z } from "zod";
import type { SidekickChartUiContext, SidekickWorkspaceContextRef } from "./types";
import { normalizeSidekickWorkspaceContext } from "../sidekick/workspace-context";

// The fallback market snapshot contains up to three bounded candle series so
// the AI can still answer when Binance blocks the serverless edge. Keep a
// generous request cap, while workspace-context normalization still limits
// each series and every UI field individually.
const MAX_CONTEXT_BYTES = 96_000;
const MAX_INDICATORS = 32;
const MAX_DRAWINGS = 64;
const MAX_WATCHLIST_IDS = 100;

const chartContextSchema = z.object({
  chartId: z.string().trim().min(1).max(120).optional(),
  symbol: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/u),
  timeframe: z.string().trim().min(1).max(12),
  exchange: z.literal("BINANCE"),
  visibleRange: z.object({ from: z.number().int().nonnegative(), to: z.number().int().nonnegative() }).refine((range) => range.to >= range.from).optional(),
  indicators: z.array(z.object({ type: z.string().trim().min(1).max(40), period: z.number().int().min(1).max(500).optional(), enabled: z.boolean().optional() })).max(MAX_INDICATORS),
  drawings: z.array(z.object({
    id: z.string().trim().max(120).optional(),
    type: z.string().trim().min(1).max(40),
    price: z.number().finite().positive().optional(),
    from: z.number().finite().optional(),
    to: z.number().finite().optional(),
    label: z.string().trim().max(120).optional(),
  })).max(MAX_DRAWINGS),
});

const workspaceContextSchema = z.object({
  workspaceId: z.string().trim().min(1).max(160),
  conversationScope: z.enum(["WORKSPACE", "CHART"]),
  chartContext: chartContextSchema.optional(),
  selectedSymbol: z.string().trim().max(40).regex(/^[A-Z0-9_]+$/u).optional(),
  selectedTimeframe: z.string().trim().max(12).optional(),
  watchlistIds: z.array(z.string().trim().min(1).max(120)).max(MAX_WATCHLIST_IDS).optional(),
  activeTab: z.enum(["MARKET", "SCANNER", "STRATEGY", "BACKTEST", "ALERTS", "PORTFOLIO", "SETTINGS"]).optional(),
  engineSnapshot: z.object({
    direction: z.string().trim().max(40).optional(),
    scenarioState: z.string().trim().max(40).optional(),
    scenarioDirection: z.string().trim().max(40).optional(),
    confidence: z.string().trim().max(40).optional(),
  }).optional(),
  marketContext: z.unknown().optional(),
});

type ParsedWorkspaceContext = z.infer<typeof workspaceContextSchema>;

export function normalizeSidekickContext(value: unknown): SidekickWorkspaceContextRef {
  const serialized = JSON.stringify(value ?? null);
  if (serialized.length > MAX_CONTEXT_BYTES) throw new Error("SIDEKICK_CONTEXT_TOO_LARGE");
  const sourceRecord = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
  const rawChart = sourceRecord?.chartContext;
  const chart = rawChart && typeof rawChart === "object" && !Array.isArray(rawChart)
    ? rawChart as Record<string, unknown>
    : undefined;
  const normalizedInput = sourceRecord
    ? {
      ...sourceRecord,
      selectedSymbol: typeof sourceRecord.selectedSymbol === "string" ? sourceRecord.selectedSymbol.toUpperCase() : sourceRecord.selectedSymbol,
      chartContext: chart ? {
        ...chart,
        symbol: typeof chart.symbol === "string" ? chart.symbol.toUpperCase() : chart.symbol,
      } : rawChart,
    }
    : value;
  const parsed = workspaceContextSchema.parse(normalizedInput) as ParsedWorkspaceContext;
  const parsedChart = parsed.chartContext as SidekickChartUiContext | undefined;
  const marketContext = normalizeSidekickWorkspaceContext(parsed.marketContext);
  return {
    workspaceId: parsed.workspaceId,
    conversationScope: parsed.conversationScope,
    selectedSymbol: parsed.selectedSymbol?.toUpperCase(),
    selectedTimeframe: parsed.selectedTimeframe,
    watchlistIds: parsed.watchlistIds,
    activeTab: parsed.activeTab,
    ...(parsed.engineSnapshot ? { engineSnapshot: parsed.engineSnapshot } : {}),
    ...(marketContext ? { marketContext } : {}),
    chartContext: parsedChart ? {
      ...parsedChart,
      symbol: parsedChart.symbol.toUpperCase(),
      indicators: parsedChart.indicators.map((indicator) => ({ ...indicator, type: indicator.type.toUpperCase() })),
    } : undefined,
  } satisfies SidekickWorkspaceContextRef;
}

export function isSidekickChartContext(value: unknown): value is SidekickChartUiContext {
  return chartContextSchema.safeParse(value).success;
}

export const SIDEKICK_CONTEXT_LIMITS = {
  maxBytes: MAX_CONTEXT_BYTES,
  maxIndicators: MAX_INDICATORS,
  maxDrawings: MAX_DRAWINGS,
  maxWatchlistIds: MAX_WATCHLIST_IDS,
} as const;
