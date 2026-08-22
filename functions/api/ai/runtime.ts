import {
  fetchFuturesKlines,
  fetchFuturesLongShortRatio,
  fetchFuturesOpenInterest,
  fetchFuturesPremiumIndex,
  fetchFuturesTicker,
  type BinanceFuturesKline,
} from "../../../src/api/binanceFutures";
import { calculateIchimoku, currentCloud, futureCloud } from "../../../src/ichimoku/calculator";
import { calculateAtr } from "../../../src/ichimoku/atr";
import { calculateMacd, calculateRsi } from "../../../src/pages/referenceMarket";
import { DEFAULT_SIDEKICK_MODEL, isSidekickModelId } from "../../../src/sidekick/model-catalog";
import { handleSidekickChat } from "../../../src/sidekick/chat-handler";
import { SIDEKICK_PROVIDER_BASE_URL } from "../../../src/sidekick/config";
import { fetchSidekickNews } from "../../../src/sidekick/news";
import type { SidekickEndpointResult } from "../../../src/sidekick/request-policy";
import type { SidekickWorkspaceContext } from "../../../src/sidekick/workspace-context";
import { normalizeSidekickContext } from "../../../src/sidekick-platform/context";
import { planSidekickIntent } from "../../../src/sidekick-platform/orchestrator";
import type {
  SidekickChatRequest,
  SidekickRunCreated,
  SidekickRunRecord,
  SidekickStreamEvent,
  SidekickStructuredResponse,
  SidekickActionPreview,
  SidekickActionDecision,
  SidekickActionStatus,
} from "../../../src/sidekick-platform/types";
import { decidePersistedAiAction, getPersistedAiActionPreview, persistAiActionDecision, persistAiActionPreview, persistAiMessages, persistAiRun, persistAiToolCall } from "./persistence";
import { sidekickToolPermission } from "../../../src/sidekick-platform/tools";
import type { SidekickToolName, SidekickToolCallRecord } from "../../../src/sidekick-platform/types";
import { deriveChartCopilotLevels, selectChartCopilotActionLevel } from "../../../src/sidekick-platform/chart-copilot";
import { buildScannerCopilotPlan } from "../../../src/sidekick-platform/scanner-copilot";
import { buildAlertRuleFromMessage } from "../../../src/sidekick-platform/alert-copilot";

export interface SidekickAiEnv {
  VIETAPI_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface AiPagesContext {
  request: Request;
  params: { path?: string | string[] };
  env: SidekickAiEnv;
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface StoredEvent {
  id: number;
  event: SidekickStreamEvent;
}

interface RunState {
  record: SidekickRunRecord;
  userId: string;
  providerKey?: string;
  request: SidekickChatRequest;
  env: SidekickAiEnv;
  events: StoredEvent[];
  actionStatuses: Map<string, SidekickActionStatus>;
}

const runs = new Map<string, RunState>();
const MAX_EVENTS_PER_RUN = 160;
const MAX_RUNS_IN_ISOLATE = 100;
// Binance's API CDN returns 403 to Cloudflare Workers egress on `fapi.*`.
// The same public Futures routes are available on the web origin, which is
// reachable from Pages Functions and still returns the identical JSON schema.
const BINANCE_BASE_URL = "https://www.binance.com/fapi/v1";
type MarketDataSource = "SERVER_BINANCE" | "CLIENT_BINANCE_LIVE";

/**
 * Keep the AI-first route on the same Supabase egress path as the legacy
 * Sidekick endpoint. VietAPI can reject direct Cloudflare-origin requests;
 * the proxy also keeps the provider key out of client-visible traffic.
 */
function proxiedProviderFetch(env: SidekickAiEnv): typeof fetch | undefined {
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const proxySecret = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!supabaseUrl || !proxySecret) return undefined;
  const proxyUrl = `${supabaseUrl}/functions/v1/vietapi-proxy`;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const sourceUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!sourceUrl.startsWith(SIDEKICK_PROVIDER_BASE_URL)) return fetch(input, init);
    const headers = new Headers(init?.headers);
    const providerKey = (headers.get("Authorization") ?? "").replace(/^Bearer\s+/iu, "").trim();
    headers.delete("Authorization");
    headers.set("X-Sidekick-Provider-Key", providerKey);
    headers.set("Authorization", `Bearer ${proxySecret}`);
    headers.set("apikey", proxySecret);
    const response = await fetch(proxyUrl, { ...init, headers });
    if ((response.status === 401 || response.status === 403)
      && response.headers.get("X-Sidekick-Upstream") !== "vietapi") {
      void response.body?.cancel().catch(() => undefined);
      return new Response(JSON.stringify({ error: "SIDEKICK_PROXY_AUTH_FAILED" }), {
        status: 502,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    return response;
  }) as typeof fetch;
}

function randomId(prefix: string): string {
  const uuid = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${uuid}`;
}

function requestPath(context: AiPagesContext): string {
  const raw = context.params.path;
  const parts = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return parts.map((part) => part.trim().toLowerCase()).filter(Boolean).join("/");
}

function timeframeInterval(value: string): string {
  const normalized = value.trim().toUpperCase();
  const interval = {
    "15M": "15m",
    "30M": "30m",
    "1H": "1h",
    "2H": "2h",
    "4H": "4h",
    "6H": "6h",
    "8H": "8h",
    "12H": "12h",
    "1D": "1d",
    "1W": "1w",
  }[normalized as string];
  if (!interval) throw new Error("UNSUPPORTED_TIMEFRAME");
  return interval;
}

function normalizeRequestedTimeframe(value: string | undefined, fallback: string): string {
  const token = value?.trim().toUpperCase().replace(/\s+/gu, "") ?? "";
  const aliases: Record<string, string> = {
    M15: "15M", M30: "30M", H1: "1H", H2: "2H", H4: "4H", H6: "6H", H8: "8H", H12: "12H", D1: "1D", W1: "1W",
  };
  const normalized = aliases[token] ?? token;
  try { timeframeInterval(normalized); return normalized; } catch { return fallback; }
}

function resolveRequestedMarket(request: SidekickChatRequest): { symbol: string; timeframe: string } {
  const chart = request.context.chartContext;
  const fallbackSymbol = (request.context.selectedSymbol ?? chart?.symbol ?? "").trim().toUpperCase();
  const fallbackTimeframe = (request.context.selectedTimeframe ?? chart?.timeframe ?? "").trim().toUpperCase();
  const timeframeToken = /\b(?:M15|M30|H1|H2|H4|H6|H8|H12|D1|W1|15M|30M|1H|2H|4H|6H|8H|12H|1D|1W)\b/iu.exec(request.message)?.[0];
  const compact = request.message.toUpperCase().replace(/\s+/gu, "");
  const symbolMatch = /\b([A-Z0-9]{2,20})\/?(?:USDT|USDC|BUSD)\b/u.exec(compact);
  const baseSymbolMatch = !symbolMatch ? /\b(BTC|ETH|BNB|SOL|XRP|ADA|DOGE|AVAX|LINK|DOT|LTC|TRX|SUI|APT|ARB|OP)\b/u.exec(request.message.toUpperCase()) : null;
  const symbol = symbolMatch ? `${symbolMatch[1]}USDT` : baseSymbolMatch ? `${baseSymbolMatch[1]}USDT` : fallbackSymbol;
  return { symbol, timeframe: normalizeRequestedTimeframe(timeframeToken, fallbackTimeframe) };
}

function readBearer(request: Request): string | undefined {
  const value = request.headers.get("authorization")?.trim() ?? "";
  const match = /^Bearer\s+([^\s]+)$/iu.exec(value);
  return match?.[1];
}

async function verifyUser(context: AiPagesContext): Promise<string> {
  const supabaseUrl = context.env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const supabaseKey = (context.env.SUPABASE_SECRET_KEY ?? context.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  const bearer = readBearer(context.request);
  // Local development can run without a Supabase project. Production with a
  // configured project always binds runs to the authenticated anonymous user.
  if (!supabaseUrl || !supabaseKey) return "local-development";
  if (!bearer) throw new Error("AUTH_REQUIRED");
  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${bearer}` },
  });
  if (!response.ok) throw new Error("AUTH_INVALID");
  const body = await response.json() as { id?: unknown };
  if (typeof body.id !== "string" || !body.id) throw new Error("AUTH_INVALID");
  return body.id;
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function oldWorkspaceContext(
  request: SidekickChatRequest,
  ticker: Awaited<ReturnType<typeof fetchFuturesTicker>>,
  candles: readonly BinanceFuturesKline[],
  resolvedMarket = resolveRequestedMarket(request),
  derivatives?: {
    premium?: Awaited<ReturnType<typeof fetchFuturesPremiumIndex>>;
    openInterest?: Awaited<ReturnType<typeof fetchFuturesOpenInterest>>;
    longShortRatio?: Awaited<ReturnType<typeof fetchFuturesLongShortRatio>>;
  },
  dataSource: MarketDataSource = "SERVER_BINANCE",
): SidekickWorkspaceContext {
  const lastIndex = candles.length - 1;
  const last = candles[lastIndex];
  if (!last) throw new Error("MARKET_DATA_UNAVAILABLE");
  const rsi = calculateRsi(candles);
  const macd = calculateMacd(candles);
  const atr = calculateAtr(candles.map((candle) => ({ high: candle.high, low: candle.low, close: candle.close }))).at(-1);
  const ichimoku = calculateIchimoku(candles.map((candle) => ({
    time: candle.openTime,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
    isClosed: candle.isClosed,
  })));
  const current = currentCloud(ichimoku, lastIndex);
  const future = futureCloud(ichimoku, lastIndex);
  const tenkan = ichimoku.tenkan[lastIndex];
  const kijun = ichimoku.kijun[lastIndex];
  const pricePosition = current
    ? last.close > current.upper ? "ABOVE_KUMO" : last.close < current.lower ? "BELOW_KUMO" : "INSIDE_KUMO"
    : "UNDEFINED";
  const polarity = (cloud: { a: number; b: number } | undefined) => cloud ? cloud.a > cloud.b ? "BULLISH" : cloud.a < cloud.b ? "BEARISH" : "FLAT" : "UNDEFINED";
  const chart = request.context.chartContext;
  const effectiveSymbol = resolvedMarket.symbol || request.context.selectedSymbol || chart?.symbol || "UNKNOWN";
  const effectiveTimeframe = resolvedMarket.timeframe || request.context.selectedTimeframe || chart?.timeframe || "UNKNOWN";
  return {
    version: 1,
    contextId: `${request.context.workspaceId}:${request.context.conversationScope}:${effectiveSymbol}:${effectiveTimeframe}:${last.closeTime}`,
    market: {
      symbol: effectiveSymbol,
      timeframe: effectiveTimeframe,
      currentPrice: ticker.lastPrice,
      dataSource,
      asOfCloseTime: last.closeTime,
      updatedAt: dataSource === "CLIENT_BINANCE_LIVE"
        ? request.context.marketContext?.market.updatedAt ?? Date.now()
        : Date.now(),
    },
    ticker: {
      priceChangePercent: ticker.priceChangePercent,
      highPrice: ticker.highPrice,
      lowPrice: ticker.lowPrice,
      quoteVolume: ticker.quoteVolume,
    },
    ...(derivatives?.premium || derivatives?.openInterest || derivatives?.longShortRatio ? {
      derivatives: {
        ...(derivatives.premium ? { markPrice: derivatives.premium.markPrice, indexPrice: derivatives.premium.indexPrice, fundingRate: derivatives.premium.lastFundingRate, nextFundingTime: derivatives.premium.nextFundingTime } : {}),
        ...(derivatives.openInterest ? { openInterest: derivatives.openInterest.openInterest } : {}),
        ...(derivatives.longShortRatio ? { longShortRatio: derivatives.longShortRatio.longShortRatio } : {}),
      },
    } : {}),
    indicators: {
      ...(rsi === null ? {} : { rsi14: rsi }),
      ...(macd === null ? {} : { macd }),
      ...(atr === undefined ? {} : { atr14: atr }),
      ichimoku: {
        ...(finite(tenkan) === undefined ? {} : { tenkan }),
        ...(finite(kijun) === undefined ? {} : { kijun }),
        ...(current ? { cloudUpper: current.upper, cloudLower: current.lower } : {}),
        ...(future ? { futureCloudUpper: future.upper, futureCloudLower: future.lower } : {}),
        pricePosition,
        tenkanVsKijun: tenkan === undefined || kijun === undefined ? "UNDEFINED" : tenkan > kijun ? "ABOVE" : tenkan < kijun ? "BELOW" : "EQUAL",
        currentCloudPolarity: polarity(current),
        futureCloudPolarity: polarity(future),
      },
    },
    candles: {
      primary: {
        timeframe: effectiveTimeframe,
        candles: candles.slice(-140).map((candle) => ({
          openTime: candle.openTime,
          closeTime: candle.closeTime,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close,
          volume: candle.volume,
          closed: candle.isClosed !== false,
        })),
      },
    },
    ui: {
      ...(request.context.activeTab ? { activeTab: request.context.activeTab } : {}),
      ...(request.context.watchlistIds?.length ? { watchlistIds: request.context.watchlistIds } : {}),
      ...(chart ? {
        chart: {
          ...(chart.chartId ? { chartId: chart.chartId } : {}),
          ...(chart.visibleRange ? { visibleRange: chart.visibleRange } : {}),
          indicators: chart.indicators,
          drawings: chart.drawings,
        },
      } : {}),
    },
    // Engine output is calculated by the dashboard and is independently
    // bounded/validated with the browser market snapshot. Preserve it even
    // when this request obtained fresh candles server-side.
    ...(request.context.marketContext?.engine
      ? { engine: request.context.marketContext.engine }
      : request.context.engineSnapshot ? { engine: request.context.engineSnapshot } : {}),
  };
}

async function serverMarketContext(request: SidekickChatRequest, signal?: AbortSignal) {
  const { symbol, timeframe } = resolveRequestedMarket(request);
  if (!symbol || !timeframe) throw new Error("MARKET_CONTEXT_REQUIRED");
  const interval = timeframeInterval(timeframe);
  const [ticker, candles, premium, openInterest, longShortRatio] = await Promise.all([
    fetchFuturesTicker(symbol, { signal, baseUrl: BINANCE_BASE_URL }),
    fetchFuturesKlines(symbol, interval, 180, { signal, baseUrl: BINANCE_BASE_URL }),
    fetchFuturesPremiumIndex(symbol, { signal, baseUrl: BINANCE_BASE_URL, timeoutMs: 4_000 }).catch(() => undefined),
    fetchFuturesOpenInterest(symbol, { signal, baseUrl: BINANCE_BASE_URL, timeoutMs: 4_000 }).catch(() => undefined),
    fetchFuturesLongShortRatio(symbol, "5m", { signal, timeoutMs: 4_000 }).catch(() => undefined),
  ]);
  if (candles.length < 60) throw new Error("MARKET_DATA_INSUFFICIENT");
  return { ticker, candles, timeframe, derivatives: { premium, openInterest, longShortRatio } };
}

/**
 * Cloudflare may be unable to reach Binance even though the browser has
 * already loaded the same public candles. The browser context is bounded and
 * normalized before it reaches this function, so it is a safe last-resort
 * read-only source for the currently open symbol/timeframe.
 */
function browserMarketContext(
  request: SidekickChatRequest,
  resolvedMarket: { symbol: string; timeframe: string },
): Awaited<ReturnType<typeof serverMarketContext>> | null {
  const context = request.context.marketContext;
  if (!context) return null;
  const contextSymbol = context.market.symbol.replace(/[^A-Za-z0-9_]/gu, "").toUpperCase();
  if (contextSymbol !== resolvedMarket.symbol) return null;

  // The chart sends primary/lower/higher series. Prefer the exact timeframe
  // requested in the question so "BTC khung 15m" can use the loaded 15m
  // candles even when the visible chart is currently on 4H.
  const series = [context.candles.primary, context.candles.lower, context.candles.higher]
    .filter((candidate): candidate is NonNullable<typeof candidate> => Boolean(candidate))
    .find((candidate) => normalizeRequestedTimeframe(candidate.timeframe, "") === resolvedMarket.timeframe);
  if (!series) return null;

  const candles = series.candles.map((candle) => ({
    openTime: candle.openTime,
    closeTime: candle.closeTime,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
    isClosed: candle.closed,
  }));
  if (candles.length < 60) return null;
  const last = candles.at(-1);
  if (!last) return null;
  const currentPrice = context.market.currentPrice;
  const highPrice = context.ticker?.highPrice && context.ticker.highPrice > 0
    ? context.ticker.highPrice
    : Math.max(currentPrice, last.high);
  const lowPrice = context.ticker?.lowPrice && context.ticker.lowPrice > 0
    ? context.ticker.lowPrice
    : Math.min(currentPrice, last.low);
  const ticker: Awaited<ReturnType<typeof fetchFuturesTicker>> = {
    apiSymbol: resolvedMarket.symbol,
    lastPrice: currentPrice,
    priceChangePercent: context.ticker?.priceChangePercent ?? 0,
    highPrice: Math.max(highPrice, currentPrice),
    lowPrice: Math.min(lowPrice, currentPrice),
    quoteVolume: Math.max(0, context.ticker?.quoteVolume ?? 0),
  };
  const markPrice = context.derivatives?.markPrice;
  const indexPrice = context.derivatives?.indexPrice;
  const fundingRate = context.derivatives?.fundingRate;
  const nextFundingTime = context.derivatives?.nextFundingTime;
  const premium = markPrice !== undefined && indexPrice !== undefined && fundingRate !== undefined && nextFundingTime !== undefined
    ? { apiSymbol: resolvedMarket.symbol, markPrice, indexPrice, lastFundingRate: fundingRate, nextFundingTime, timestamp: context.market.updatedAt ?? Date.now() }
    : undefined;
  const openInterest = context.derivatives?.openInterest === undefined
    ? undefined
    : { apiSymbol: resolvedMarket.symbol, openInterest: Math.max(0, context.derivatives.openInterest), timestamp: context.market.updatedAt ?? Date.now() };
  const longShortRatio = context.derivatives?.longShortRatio === undefined
    ? undefined
    : { apiSymbol: resolvedMarket.symbol, longAccount: 0, shortAccount: 0, longShortRatio: Math.max(0, context.derivatives.longShortRatio), timestamp: context.market.updatedAt ?? Date.now() };
  return {
    ticker,
    candles,
    timeframe: resolvedMarket.timeframe,
    derivatives: { premium, openInterest, longShortRatio },
  };
}

function assistantTurns(request: SidekickChatRequest): { role: "user" | "assistant"; content: string }[] {
  const history = (request.history ?? []).filter((turn) => turn.content.trim()).slice(-10);
  const turns: { role: "user" | "assistant"; content: string }[] = [];
  for (const turn of history) {
    const expected = turns.length % 2 === 0 ? "user" : "assistant";
    if (turn.role === expected) turns.push({ role: turn.role, content: turn.content.trim().slice(0, turn.role === "user" ? 500 : 4_000) });
  }
  if (turns.at(-1)?.role !== "user") turns.push({ role: "user", content: request.message.trim().slice(0, 500) });
  return turns.length ? turns : [{ role: "user", content: request.message.trim().slice(0, 500) }];
}

function evidenceFromWorkspace(workspace: SidekickWorkspaceContext): SidekickStructuredResponse["evidence"] {
  const indicators = workspace.indicators;
  const engine = workspace.engine;
  return [
    { id: "market.currentPrice", source: "MARKET" as const, label: "Giá hiện tại", value: workspace.market.currentPrice, asOf: workspace.market.updatedAt },
    ...(indicators?.rsi14 === undefined ? [] : [{ id: "indicator.rsi14", source: "INDICATOR" as const, label: "RSI14", value: indicators.rsi14, asOf: workspace.market.asOfCloseTime }]),
    ...(indicators?.macd === undefined ? [] : [{ id: "indicator.macd", source: "INDICATOR" as const, label: "MACD", value: indicators.macd, asOf: workspace.market.asOfCloseTime }]),
    ...(indicators?.atr14 === undefined ? [] : [{ id: "indicator.atr14", source: "INDICATOR" as const, label: "ATR14", value: indicators.atr14, asOf: workspace.market.asOfCloseTime }]),
    ...(indicators?.ichimoku?.tenkan === undefined ? [] : [{ id: "indicator.ichimoku.tenkan", source: "INDICATOR" as const, label: "Ichimoku Tenkan", value: indicators.ichimoku.tenkan, asOf: workspace.market.asOfCloseTime }]),
    ...(indicators?.ichimoku?.kijun === undefined ? [] : [{ id: "indicator.ichimoku.kijun", source: "INDICATOR" as const, label: "Ichimoku Kijun", value: indicators.ichimoku.kijun, asOf: workspace.market.asOfCloseTime }]),
    ...(engine?.pivot ? [{ id: "engine.pivot", source: "ENGINE" as const, label: "Pivot levels", value: engine.pivot, asOf: workspace.market.asOfCloseTime, provenance: "PIVOT" }]: []),
    ...(engine?.trendlines?.length ? [{ id: "engine.trendlines", source: "ENGINE" as const, label: "Auto trendlines", value: engine.trendlines, asOf: workspace.market.asOfCloseTime, provenance: "AUTO_TRENDLINE" }]: []),
    ...(engine?.fibonacci ? [{ id: "engine.fibonacci", source: "ENGINE" as const, label: "Auto Fibonacci", value: engine.fibonacci, asOf: workspace.market.asOfCloseTime, provenance: "AUTO_FIB" }]: []),
    ...(engine?.ichimokuEngine ? [{ id: "engine.ichimoku", source: "ENGINE" as const, label: "Ichimoku engine", value: engine.ichimokuEngine, asOf: workspace.market.asOfCloseTime, provenance: "ICHIMOKU" }]: []),
    ...(engine?.volume ? [{ id: "engine.volume", source: "ENGINE" as const, label: "Volume and liquidity", value: engine.volume, asOf: workspace.market.asOfCloseTime, provenance: "VOLUME_PROFILE" }]: []),
    ...(engine?.priceMap ? [{ id: "engine.priceMap", source: "ENGINE" as const, label: "Engine price map", value: engine.priceMap, asOf: workspace.market.asOfCloseTime, provenance: "FOUR_TAB_ORCHESTRATOR" }]: []),
  ];
}

function actionPreviews(request: SidekickChatRequest, plan: ReturnType<typeof planSidekickIntent>, evidence: SidekickStructuredResponse["evidence"]): SidekickActionPreview[] {
  const message = request.message.toLocaleLowerCase("vi-VN");
  const requestedMarket = resolveRequestedMarket(request);
  const evidenceIds = evidence.map((item) => item.id);
  const expiresAt = Date.now() + 10 * 60_000;
  const action = (type: SidekickActionPreview["type"], permission: SidekickActionPreview["permission"], payload: Record<string, unknown>): SidekickActionPreview => ({
    id: randomId("action"),
    type,
    permission,
    payload,
    evidenceIds,
    expiresAt,
    requiresConfirmation: true,
  });
  const workspace = request.context.marketContext;
  if (workspace && plan.agent === "SCANNER") {
    const scannerPlan = buildScannerCopilotPlan(request.message, workspace.market.timeframe, workspace.scanner?.results ?? []);
    return [action("OPEN_SCANNER", "SAFE_WRITE", {
      symbol: workspace.market.symbol,
      timeframe: scannerPlan.dsl.timeframe,
      dsl: scannerPlan.dsl,
    })];
  }
  if (workspace) {
    const level = selectChartCopilotActionLevel(workspace, request.message);
    if (level) {
      const type = level.low === level.high ? "SHOW_LEVEL" : "SHOW_ZONE";
      return [action(type, "SAFE_WRITE", {
        symbol: workspace.market.symbol,
        timeframe: workspace.market.timeframe,
        low: level.low,
        high: level.high,
        label: level.label ?? "Chart Copilot level",
        levelType: level.type,
      })];
    }
  }
  if (plan.agent === "SCANNER" && /(?:lưu|save|tạo scanner|build scanner|ghi scanner)/u.test(message)) {
    return [action("SAVE_SCANNER", "SAFE_WRITE", { symbol: requestedMarket.symbol, timeframe: requestedMarket.timeframe, prompt: request.message })];
  }
  if (plan.agent === "STRATEGY" && /(?:lưu|save|tạo chiến lược|build strategy|ghi chiến lược)/u.test(message)) {
    return [action("SAVE_STRATEGY", "SAFE_WRITE", { symbol: requestedMarket.symbol, timeframe: requestedMarket.timeframe, prompt: request.message })];
  }
  if (plan.agent === "ALERT" && /(?:tạo|đặt|create|báo khi|alert)/u.test(message)) {
    const definition = buildAlertRuleFromMessage(request.message, requestedMarket.symbol, requestedMarket.timeframe);
    if (!definition) return [];
    return [action("CREATE_ALERT", "SAFE_WRITE", {
      symbol: requestedMarket.symbol,
      timeframe: requestedMarket.timeframe,
      prompt: request.message,
      definition,
    })];
  }
  if (/(?:đặt lệnh|place order|mở lệnh|vào lệnh)/u.test(message)) {
    return [action("PLACE_DEMO_ORDER", "DEMO_WRITE", { symbol: requestedMarket.symbol, timeframe: requestedMarket.timeframe, prompt: request.message, mode: "FUTURES_DEMO" })];
  }
  return [];
}

function responseFromChat(content: string, workspace: SidekickWorkspaceContext, request: SidekickChatRequest, plan: ReturnType<typeof planSidekickIntent>): SidekickStructuredResponse {
  const evidence = evidenceFromWorkspace(workspace);
  const levels = deriveChartCopilotLevels(workspace);
  const scanner = plan.agent === "SCANNER"
    ? buildScannerCopilotPlan(request.message, workspace.market.timeframe, workspace.scanner?.results ?? [])
    : undefined;
  const provenanceWarning = workspace.market.dataSource === "CLIENT_BINANCE_LIVE"
    ? "Số liệu thị trường lấy từ luồng Binance đã xác thực trên chart trong lượt hỏi này."
    : "Số liệu thị trường lấy từ Binance server-side đã xác thực.";
  return {
    schemaVersion: "1.0",
    summary: content,
    sections: [{ title: "Sidekick", content, evidenceIds: evidence.map((item) => item.id) }],
    levels,
    ...(scanner ? { scanner } : {}),
    evidence,
    actions: actionPreviews(request, plan, evidence),
    warnings: [provenanceWarning, "Đây là phân tích có điều kiện, không phải lệnh giao dịch."],
    dataAsOf: workspace.market.asOfCloseTime,
  };
}

function actionStatus(state: RunState, actionId: string, now = Date.now()): SidekickActionStatus {
  const current = state.actionStatuses.get(actionId);
  if (current && current !== "PENDING") return current;
  const action = state.record.response?.actions.find((item) => item.id === actionId);
  if (!action) throw new Error("AI_ACTION_NOT_FOUND");
  if (action.expiresAt <= now) {
    state.actionStatuses.set(actionId, "EXPIRED");
    return "EXPIRED";
  }
  state.actionStatuses.set(actionId, "PENDING");
  return "PENDING";
}

function emit(state: RunState, event: SidekickStreamEvent): void {
  const stored = { id: (state.events.at(-1)?.id ?? 0) + 1, event };
  state.events.push(stored);
  if (state.events.length > MAX_EVENTS_PER_RUN) state.events.splice(0, state.events.length - MAX_EVENTS_PER_RUN);
}

function startTool(state: RunState, tool: SidekickToolName, argumentsValue: Record<string, unknown>): SidekickToolCallRecord {
  const record: SidekickToolCallRecord = {
    id: randomId("tool"),
    runId: state.record.id,
    tool,
    permission: sidekickToolPermission(tool),
    arguments: argumentsValue,
    status: "STARTED",
    createdAt: Date.now(),
  };
  void persistAiToolCall(state.env, state.userId, record).catch(() => undefined);
  emit(state, { event: "ai.tool.started", data: { runId: state.record.id, tool, callId: record.id } });
  return record;
}

function completeTool(state: RunState, record: SidekickToolCallRecord, result: unknown, status: "COMPLETED" | "FAILED" = "COMPLETED"): void {
  const completed: SidekickToolCallRecord = {
    ...record,
    result,
    status,
    latencyMs: Math.max(0, Date.now() - record.createdAt),
  };
  void persistAiToolCall(state.env, state.userId, completed).catch(() => undefined);
  emit(state, { event: "ai.tool.completed", data: { runId: state.record.id, tool: record.tool, callId: record.id, status, latencyMs: completed.latencyMs ?? 0 } });
}

function trimRuns(): void {
  while (runs.size > MAX_RUNS_IN_ISOLATE) {
    const oldest = runs.keys().next().value as string | undefined;
    if (!oldest) return;
    runs.delete(oldest);
  }
}

async function executeRun(state: RunState): Promise<void> {
  const { request, env } = state;
  const plan = planSidekickIntent(request.message, request.context);
  state.record.agent = plan.agent;
  state.record.status = "PLANNING";
  await persistAiRun(state.env, state.userId, request, state.record).catch(() => undefined);
  emit(state, { event: "ai.run.started", data: { runId: state.record.id, conversationId: state.record.conversationId, agent: plan.agent } });
  emit(state, { event: "ai.agent.started", data: { runId: state.record.id, agent: plan.agent } });
  try {
    state.record.status = "EXECUTING_TOOLS";
    await persistAiRun(state.env, state.userId, request, state.record).catch(() => undefined);
    const requestedMarket = resolveRequestedMarket(request);
    const quoteTool = startTool(state, "market.getQuote", { symbol: requestedMarket.symbol });
    const tickerInfoTool = startTool(state, "market.getTickerInfo", { symbol: requestedMarket.symbol });
    const candlesTool = startTool(state, "market.getCandles", {
      symbol: requestedMarket.symbol,
      timeframe: requestedMarket.timeframe,
      limit: 180,
    });
    let server: Awaited<ReturnType<typeof serverMarketContext>>;
    let dataSource: MarketDataSource = "SERVER_BINANCE";
    try {
      server = await serverMarketContext(request);
      completeTool(state, quoteTool, { lastPrice: server.ticker.lastPrice, asOf: Date.now() });
      completeTool(state, tickerInfoTool, {
        priceChangePercent: server.ticker.priceChangePercent,
        highPrice: server.ticker.highPrice,
        lowPrice: server.ticker.lowPrice,
        quoteVolume: server.ticker.quoteVolume,
        derivatives: {
          fundingRate: server.derivatives.premium?.lastFundingRate,
          openInterest: server.derivatives.openInterest?.openInterest,
          longShortRatio: server.derivatives.longShortRatio?.longShortRatio,
        },
      });
      completeTool(state, candlesTool, { count: server.candles.length, timeframe: server.timeframe });
    } catch (error) {
      const fallback = browserMarketContext(request, requestedMarket);
      if (!fallback) {
        completeTool(state, quoteTool, { error: error instanceof Error ? error.message : "MARKET_DATA_FAILED" }, "FAILED");
        completeTool(state, tickerInfoTool, { error: error instanceof Error ? error.message : "MARKET_DATA_FAILED" }, "FAILED");
        completeTool(state, candlesTool, { error: error instanceof Error ? error.message : "MARKET_DATA_FAILED" }, "FAILED");
        throw error;
      }
      server = fallback;
      dataSource = "CLIENT_BINANCE_LIVE";
      const fallbackFrom = error instanceof Error ? error.message : "MARKET_DATA_FAILED";
      completeTool(state, quoteTool, { lastPrice: server.ticker.lastPrice, asOf: Date.now(), source: dataSource, fallbackFrom });
      completeTool(state, tickerInfoTool, {
        priceChangePercent: server.ticker.priceChangePercent,
        highPrice: server.ticker.highPrice,
        lowPrice: server.ticker.lowPrice,
        quoteVolume: server.ticker.quoteVolume,
        source: dataSource,
        derivatives: {
          fundingRate: server.derivatives.premium?.lastFundingRate,
          openInterest: server.derivatives.openInterest?.openInterest,
          longShortRatio: server.derivatives.longShortRatio?.longShortRatio,
        },
      });
      completeTool(state, candlesTool, { count: server.candles.length, timeframe: server.timeframe, source: dataSource, fallbackFrom });
    }
    const workspace = oldWorkspaceContext(request, server.ticker, server.candles, requestedMarket, server.derivatives, dataSource);
    const indicatorTool = startTool(state, "indicator.calculate", { indicators: request.context.chartContext?.indicators ?? [] });
    completeTool(state, indicatorTool, { rsi14: workspace.indicators?.rsi14, macd: workspace.indicators?.macd, ichimoku: Boolean(workspace.indicators?.ichimoku) });
    const structureTool = startTool(state, "analysis.detectStructure", { symbol: workspace.market.symbol, timeframe: workspace.market.timeframe });
    completeTool(state, structureTool, { engineContext: Boolean(workspace.engine), candles: workspace.candles.primary.candles.length });
    const newsRequested = /(?:tin\s+tức|tin\s+mới|news|headline|cpi|fed|fomc|etf)/iu.test(request.message);
    const newsTool = newsRequested ? startTool(state, "news.getLatest", { symbol: workspace.market.symbol, limit: 8 }) : null;
    const news = newsRequested ? await fetchSidekickNews(request.message, workspace.market.symbol) : [];
    if (newsTool) completeTool(state, newsTool, { count: news.length, items: news.map((item) => ({ title: item.title, source: item.source, url: item.url, publishedAt: item.publishedAt })) });
    const legacyBody = {
      snapshotId: workspace.contextId,
      model: isSidekickModelId(request.model) ? request.model : DEFAULT_SIDEKICK_MODEL,
      currentPrice: workspace.market.currentPrice,
      pricePrecision: workspace.market.pricePrecision,
      locale: "vi-VN" as const,
      messages: assistantTurns(request),
      workspace,
      ...(news.length ? { news } : {}),
    };
    let streamedContent = "";
    const result: SidekickEndpointResult = await handleSidekickChat({
      method: "POST",
      environmentKey: state.providerKey ?? env.VIETAPI_API_KEY,
      clientIdentifier: `ai:${state.record.id}`,
      body: JSON.stringify(legacyBody),
      providerFetch: proxiedProviderFetch(env),
      onContent: (delta) => {
        streamedContent += delta;
        emit(state, { event: "ai.text.delta", data: { runId: state.record.id, delta } });
      },
      onReasoningActivity: () => undefined,
    });
    if (result.status !== 200 || !result.body || typeof result.body !== "object" || typeof (result.body as { content?: unknown }).content !== "string") {
      const error = result.body && typeof result.body === "object" && typeof (result.body as { error?: unknown }).error === "string"
        ? (result.body as { error: string }).error
        : "SIDEKICK_AI_FAILED";
      throw new Error(error);
    }
    const content = (result.body as { content: string }).content;
    const response = responseFromChat(content, workspace, request, plan);
    state.record.status = "COMPLETED";
    state.record.completedAt = Date.now();
    state.record.response = response;
    for (const action of response.actions) state.actionStatuses.set(action.id, "PENDING");
    await persistAiMessages(state.env, state.userId, request, response).catch(() => undefined);
    await persistAiRun(state.env, state.userId, request, state.record).catch(() => undefined);
    await Promise.all(response.actions.map((action) => persistAiActionPreview(state.env, state.userId, state.record.id, action).catch(() => undefined)));
    if (!streamedContent) emit(state, { event: "ai.text.delta", data: { runId: state.record.id, delta: content } });
    for (const action of response.actions) emit(state, { event: "ai.action.preview", data: { runId: state.record.id, action } });
    emit(state, { event: "ai.agent.completed", data: { runId: state.record.id, agent: plan.agent } });
    emit(state, { event: "ai.run.completed", data: { runId: state.record.id, response } });
  } catch (error) {
    state.record.status = "FAILED";
    state.record.completedAt = Date.now();
    state.record.errorCode = error instanceof Error ? error.message : "SIDEKICK_AI_FAILED";
    // Keep the production diagnostic useful without ever logging the provider
    // key or prompt contents. Cloudflare tail then distinguishes auth, model,
    // market-data, and upstream failures during deployment verification.
    console.error("[sidekick-ai] run failed", {
      runId: state.record.id,
      code: state.record.errorCode,
      model: state.record.model,
    });
    await persistAiRun(state.env, state.userId, request, state.record).catch(() => undefined);
    emit(state, { event: "ai.run.failed", data: { runId: state.record.id, code: state.record.errorCode, retryable: state.record.errorCode === "PROVIDER_UNAVAILABLE" } });
  }
}

export async function createAiRun(
  request: SidekickChatRequest,
  env: SidekickAiEnv,
  userId = "local-development",
  providerKey?: string,
): Promise<{ created: SidekickRunCreated; execute: Promise<void> }> {
  const conversationId = request.conversationId?.trim() || randomId("conv");
  const runId = randomId("run");
  const state: RunState = {
    record: {
      id: runId,
      conversationId,
      agent: "ORCHESTRATOR",
      status: "QUEUED",
      model: isSidekickModelId(request.model) ? request.model : DEFAULT_SIDEKICK_MODEL,
      startedAt: Date.now(),
    },
    userId,
    providerKey: providerKey?.trim() || env.VIETAPI_API_KEY?.trim(),
    request,
    env,
    events: [],
    actionStatuses: new Map(),
  };
  runs.set(runId, state);
  trimRuns();
  const execute = executeRun(state);
  return {
    created: {
      version: "1.0.0",
      runId,
      conversationId,
      status: "QUEUED",
      streamUrl: `/api/ai/runs/${runId}/stream`,
    },
    execute,
  };
}

export function getAiRun(runId: string, userId?: string): SidekickRunRecord | null {
  const state = runs.get(runId);
  if (!state || (userId !== undefined && state.userId !== userId)) return null;
  return state.record;
}

export async function decideAiAction(runId: string, actionId: string, decision: SidekickActionDecision, userId: string, env?: SidekickAiEnv): Promise<{ runId: string; action: SidekickActionPreview; status: SidekickActionStatus }> {
  const state = runs.get(runId);
  if (!state) {
    if (!env) throw new Error("AI_RUN_NOT_FOUND");
    const persisted = await getPersistedAiActionPreview(env, userId, runId, actionId);
    if (!persisted) throw new Error("AI_ACTION_NOT_FOUND");
    const current = persisted.status === "PENDING" && persisted.action.expiresAt <= Date.now() ? "EXPIRED" : persisted.status;
    if (current !== "PENDING") return { runId, action: persisted.action, status: current };
    const status = await decidePersistedAiAction(env, userId, actionId, decision);
    return { runId, action: persisted.action, status: status ?? (decision === "CONFIRM" ? "CONFIRMED" : "REJECTED") };
  }
  if (state.userId !== userId) throw new Error("AI_ACTION_FORBIDDEN");
  const action = state.record.response?.actions.find((item) => item.id === actionId);
  if (!action) throw new Error("AI_ACTION_NOT_FOUND");
  const current = actionStatus(state, actionId);
  if (current === "EXPIRED") return { runId, action, status: current };
  if (current !== "PENDING") return { runId, action, status: current };
  const status: SidekickActionStatus = decision === "CONFIRM" ? "CONFIRMED" : "REJECTED";
  state.actionStatuses.set(actionId, status);
  void persistAiActionDecision(state.env, state.userId, actionId, status).catch(() => undefined);
  emit(state, { event: "ai.action.decided", data: { runId, actionId, decision: status } });
  return { runId, action, status };
}

export function streamAiRun(runId: string, afterId = 0, userId?: string): Response {
  const state = runs.get(runId);
  if (!state) return new Response(JSON.stringify({ error: "AI_RUN_NOT_FOUND" }), { status: 404, headers: { "Content-Type": "application/json" } });
  if (userId !== undefined && state.userId !== userId) return new Response(JSON.stringify({ error: "AI_RUN_FORBIDDEN" }), { status: 403, headers: { "Content-Type": "application/json" } });
  const encoder = new TextEncoder();
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cursor = afterId;
  const maxPolls = 1_500;
  let polls = 0;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      // Do not retain callbacks from this request in executeRun. Cloudflare
      // Pages can run the POST and SSE requests in different request contexts;
      // cross-request subscriber callbacks make Workers cancel the stream as a
      // hung request. Polling the bounded in-memory event log keeps the SSE
      // connection owned by one request while still delivering live events.
      const poll = () => {
        if (closed) return;
        polls += 1;
        for (const item of state.events) {
          if (item.id <= cursor) continue;
          cursor = item.id;
          controller.enqueue(encoder.encode(`id: ${item.id}\nevent: ${item.event.event}\ndata: ${JSON.stringify(item.event.data)}\n\n`));
          if (item.event.event === "ai.run.completed" || item.event.event === "ai.run.failed") {
            closed = true;
            controller.close();
            return;
          }
        }
        if (polls >= maxPolls) {
          closed = true;
          controller.enqueue(encoder.encode(`event: ai.run.failed\ndata: ${JSON.stringify({ runId, code: "AI_STREAM_TIMEOUT", retryable: true })}\n\n`));
          controller.close();
          return;
        }
        timer = setTimeout(poll, 100);
      };
      poll();
    },
    cancel() {
      closed = true;
      if (timer !== undefined) clearTimeout(timer);
    },
  });
  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export { normalizeSidekickContext, requestPath, verifyUser };
