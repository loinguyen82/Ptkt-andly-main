import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  LineSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, type TradingPair, type Timeframe } from "@/data/tradingData";
import { spiderCandleFromBinance } from "@/spidertrend-ichimoku/binance-adapter";
import {
  createFullIchimokuChartAdapter,
  type FullIchimokuChartAdapter,
  type IchimokuAnalysisSnapshot,
} from "@/spidertrend-ichimoku";
import {
  createAutoFibChartAdapter,
  type AutoFibChartAdapter,
  type AutoFibSnapshot,
} from "@/auto-fib";
import {
  trendlinePresentationCursor,
  type EngineOutput,
} from "@/spidertrend-auto-trendline";
import {
  createPivotChartAdapter,
  projectPivotsToChart,
  type ChartCandle,
  type DailyPivotRecord,
  type PivotChartAdapter,
  type PivotIndicatorSettings,
} from "@/pivot-engine";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { ChartObjectRegistry } from "@/presentation/non-invasive-layer-bridge";
import { type PresentationSettings } from "@/presentation/presentation-settings";
import { DEFAULT_TRENDLINE_UI_SETTINGS, type TrendlineUiSettings } from "@/trendlineSettings";
import { semanticZoomFromBarSpacing, type SemanticZoom } from "@/presentation/semantic-zoom";
import { SafeRendererPresentationBridge } from "@/presentation/renderer-presentation-bridge";
import type { AnnotationCandidate } from "@/presentation/annotation-materializer";
import { buildPresentationDiagnostics, validatePresentationScope } from "@/presentation/presentation-diagnostics";
import { collisionFilteredLabels } from "@/presentation/annotation-label-layout";
import { OverlayInteractionStore } from "@/presentation/overlay-interaction-state";
import { OverlayRenderState } from "@/presentation/overlay-render-state";
import { VisualHysteresis } from "@/presentation/visual-hysteresis";
import { materializeOperations } from "@/presentation/overlay-operation-plan";
import { selectTabAnnotations } from "@/presentation/tab-overlay-policy";
import { plainTradingText, qualitativeStrength } from "@/presentation/everyday-language";
import type { SidekickChartOperation } from "@/sidekick/types";
import { selectTrendlineViewLines } from "@/features/analysis/trendlineView";
import { buildTrendlineLiveProjection } from "@/features/analysis/trendlineLivePresentation";
import { useMarketDataSeries } from "@/features/market/useMarketDataSeries";
import {
  buildLiveCandlestickBar,
  replaceClosedCandlestickSeriesData,
} from "./candlestick-live-data";

interface CandlestickChartProps {
  candles: readonly BinanceFuturesKline[];
  runningCandle?: BinanceFuturesKline;
  pair: TradingPair;
  timeframe: Timeframe;
  loading: boolean;
  pivotRecords?: readonly DailyPivotRecord[];
  pivotSettings?: PivotIndicatorSettings;
  getDailyPeriodId?: (timestampMs: number) => string | null;
  autoFibSnapshot?: AutoFibSnapshot | null;
  autoFibVisibleRatios?: readonly number[];
  ichimokuSnapshot?: IchimokuAnalysisSnapshot | null;
  trendlineSettings?: TrendlineUiSettings;
  trendlineOutput?: EngineOutput;
  analysisSnapshot?: FourTabAnalysisSnapshot | null;
  analysisTab?: "trend" | "price" | "flow" | "scenario";
  presentationSettings?: PresentationSettings;
  sidekickOperations?: readonly SidekickChartOperation[];
}

type ChartRuntime = {
  chart: IChartApi;
  candleSeries: ISeriesApi<"Candlestick">;
  currentPriceLine: IPriceLine;
  pivotAdapter: PivotChartAdapter;
  autoFibAdapter: AutoFibChartAdapter;
  ichimokuAdapter: FullIchimokuChartAdapter;
  trendlineSeries: ISeriesApi<"Line">[];
  trendlineStates: { lineId: string; series: ISeriesApi<"Line">; color: string; baseLineWidth: 1 | 2 | 3 | 4; nearTouch: boolean; supplemental?: boolean; objectId?: string }[];
  trendlinePulse?: number;
  trendlinePresentationKey?: string;
  pendingEntryLines: IPriceLine[];
  pendingEntryKey?: string;
  annotationLines: IPriceLine[];
  sidekickPriceLines: IPriceLine[];
  sidekickGuideSeries: ISeriesApi<"Line">[];
  runningCandle?: CandlestickData<UTCTimestamp>;
  viewportKey?: string;
  visualHysteresis: VisualHysteresis;
  overlayRenderState: OverlayRenderState;
  overlayInteraction: OverlayInteractionStore;
  rendererBridge: SafeRendererPresentationBridge;
};

function toChartTime(timestamp: number): UTCTimestamp {
  return Math.floor(timestamp / 1_000) as UTCTimestamp;
}

function chartPriceDigits(value: number | undefined) {
  const absolute = Math.abs(value ?? 0);
  if (absolute < 0.001) return 8;
  if (absolute < 1) return 6;
  if (absolute < 10) return 4;
  return 2;
}

function chartZone(value: { low: number; high: number } | { zone: { low: number; high: number } } | undefined) {
  if (!value) return undefined;
  return "zone" in value ? value.zone : value;
}

function annotationTone(id: string): string {
  if (id === "invalidation" || id === "alternative-invalidation") return "border-[#6b303b] bg-[#321d23]/95 text-[#f6a0ad]";
  if (id === "target-x" || id === "alternative-target") return "border-[#285548] bg-[#11261f]/95 text-[#8ee8bd]";
  if (id === "target-y") return "border-[#2f4f73] bg-[#162538]/95 text-[#9fc9ff]";
  if (id === "target-z") return "border-[#55416f] bg-[#251d31]/95 text-[#d2b8f5]";
  if (id === "poc" || id === "liquidity") return "border-[#28505c] bg-[#13252b]/95 text-[#8bd6ea]";
  return "border-[#66571f] bg-[#332b13]/95 text-[#f8df76]";
}

function decisionLineWidth(id: string): 1 | 2 {
  return id === "checkpoint" || id === "target-x" || id === "invalidation" ? 2 : 1;
}

function syncTrendlinePulse(runtime: ChartRuntime, enabled: boolean): void {
  const shouldPulse = enabled && runtime.trendlineStates.some((state) => state.nearTouch);
  if (!shouldPulse) {
    if (runtime.trendlinePulse) {
      window.clearInterval(runtime.trendlinePulse);
      runtime.trendlinePulse = undefined;
    }
    return;
  }
  if (runtime.trendlinePulse) return;

  runtime.trendlinePulse = window.setInterval(() => {
    const phase = (performance.now() % 1_600) / 1_600;
    const glow = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
    for (const state of runtime.trendlineStates) {
      const renderState = state.objectId ? runtime.overlayRenderState.get(state.objectId) : "DEFAULT";
      if (!state.nearTouch || renderState !== "DEFAULT") continue;
      state.series.applyOptions({ color: glow > 0.55 ? "#fff7ed" : state.supplemental ? "#fbbf24" : state.color, lineWidth: state.baseLineWidth });
    }
  }, 120);
}

export default function CandlestickChart({
  candles,
  runningCandle,
  pair,
  timeframe,
  loading,
  pivotRecords,
  pivotSettings,
  getDailyPeriodId,
  autoFibSnapshot,
  autoFibVisibleRatios,
  ichimokuSnapshot,
  trendlineSettings,
  trendlineOutput,
  analysisSnapshot,
  analysisTab = "scenario",
  presentationSettings,
  sidekickOperations = [],
}: CandlestickChartProps) {
  // The dashboard subscribes to closed history only. Keep the high-frequency
  // forming candle subscription inside the chart so live ticks do not rerender
  // unrelated analysis panels.
  const liveSeries = useMarketDataSeries(pair.apiSymbol, binanceIntervalByTimeframe[timeframe], {
    limit: 1,
    enabled: false,
  });
  const effectiveRunningCandle = liveSeries.running ?? runningCandle;
  const hostRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<ChartRuntime | null>(null);
  const latestRunningCandleRef = useRef(effectiveRunningCandle);
  const latestPriceRef = useRef(pair.currentPrice);
  latestRunningCandleRef.current = effectiveRunningCandle;
  latestPriceRef.current = pair.currentPrice;
  const longPressTimers = useRef(new Map<string, number>());
  const [visibleAnnotations, setVisibleAnnotations] = useState<readonly (AnnotationCandidate & { labelPlacement?: { top: number; side: "left" | "right" } })[]>([]);
  const [annotationSelection, setAnnotationSelection] = useState<{ id?: string; pinned: ReadonlySet<string> }>({ pinned: new Set() });
  const [semanticZoom, setSemanticZoom] = useState<SemanticZoom>("NORMAL");
  const [showTrendlineDetails, setShowTrendlineDetails] = useState(false);
  const [trendlineDetails, setTrendlineDetails] = useState<{ id: string; side: string; price: number; score: number; supplemental?: boolean; confluenceCount: number; confluenceSources: string[] }[]>([]);
  const [, setPendingEntries] = useState<{ price: number; type: "LONG" | "SHORT"; score: number }[]>([]);
  const closedCandles = useMemo(
    () => candles.filter((candle) => candle.isClosed === true),
    [candles],
  );
  // Only official closed bars are passed through setData(). The running bar is
  // updated independently so a stream refresh cannot invalidate the series'
  // internal bar-color cache.
  const baseCandles = closedCandles;
  const chartData = useMemo(() => baseCandles.map((candle) => ({
    time: toChartTime(candle.openTime),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  })), [baseCandles]);
  const runningCandleOpenTime = effectiveRunningCandle?.openTime;
  const trendlineCursor = useMemo(() => trendlinePresentationCursor(
    baseCandles.length,
    baseCandles.at(-1)?.openTime,
    runningCandleOpenTime,
  ), [baseCandles, runningCandleOpenTime]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#0b0e11" },
        textColor: "#848e9c",
        fontSize: 12,
        fontFamily: "Inter, Segoe UI, Roboto, Arial, sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "#1f242c" },
        horzLines: { color: "#1f242c" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#5e6673", width: 1, labelBackgroundColor: "#2b3139" },
        horzLine: { color: "#5e6673", width: 1, labelBackgroundColor: "#2b3139" },
      },
      rightPriceScale: {
        borderVisible: true,
        borderColor: "#2b3139",
        scaleMargins: { top: 0.1, bottom: 0.13 },
        minimumWidth: 82,
      },
      timeScale: {
        borderVisible: true,
        borderColor: "#2b3139",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 7,
        minBarSpacing: 2,
        rightBarStaysOnScroll: true,
        lockVisibleTimeRangeOnResize: false,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: true,
        axisDoubleClickReset: true,
      },
      kineticScroll: { touch: true, mouse: false },
    });
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#0ecb81",
      downColor: "#f6465d",
      borderVisible: false,
      wickUpColor: "#0ecb81",
      wickDownColor: "#f6465d",
      priceLineVisible: false,
      lastValueVisible: true,
    });
    const currentPriceLine = candleSeries.createPriceLine({
      price: 0,
      color: "#fcd535",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: "Giá hiện tại",
    });
    const pivotAdapter = createPivotChartAdapter(candleSeries);
    pivotAdapter.mount();
    const autoFibAdapter = createAutoFibChartAdapter(candleSeries);
    const ichimokuAdapter = createFullIchimokuChartAdapter(chart);
    const trendlineSeries: ISeriesApi<"Line">[] = [];
    const trendlineStates: ChartRuntime["trendlineStates"] = [];
    const runtime: ChartRuntime = { chart, candleSeries, currentPriceLine, pivotAdapter, autoFibAdapter, ichimokuAdapter, trendlineSeries, trendlineStates, pendingEntryLines: [], annotationLines: [], sidekickPriceLines: [], sidekickGuideSeries: [], visualHysteresis: new VisualHysteresis(), overlayRenderState: new OverlayRenderState(), overlayInteraction: new OverlayInteractionStore(), rendererBridge: new SafeRendererPresentationBridge(new Map()) };
    runtimeRef.current = runtime;
    const timeScale = chart.timeScale();
    const onVisibleRangeChange = () => {
      const range = timeScale.getVisibleLogicalRange();
      const visibleBars = range ? Math.max(1, range.to - range.from) : 0;
      const barSpacing = visibleBars > 0
        ? timeScale.width() / visibleBars
        : timeScale.options().barSpacing;
      const nextZoom = semanticZoomFromBarSpacing(barSpacing);
      setSemanticZoom((current) => current === nextZoom ? current : nextZoom);
    };
    timeScale.subscribeVisibleLogicalRangeChange(onVisibleRangeChange);
    onVisibleRangeChange();

    return () => {
      timeScale.unsubscribeVisibleLogicalRangeChange(onVisibleRangeChange);
      if (runtimeRef.current === runtime) runtimeRef.current = null;
      if (runtime.trendlinePulse) window.clearInterval(runtime.trendlinePulse);
      pivotAdapter.destroy();
      autoFibAdapter.destroy();
      ichimokuAdapter.destroy();
      for (const series of trendlineSeries) chart.removeSeries(series);
      chart.remove();
    };
  }, []);

  // Replace official history only when it changes. setData() removes bars that
  // are not in its input, so restore any running candle synchronously.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    runtime.runningCandle = replaceClosedCandlestickSeriesData(
      runtime.candleSeries,
      chartData,
      latestRunningCandleRef.current,
      latestPriceRef.current,
    );
    runtime.candleSeries.applyOptions({
      priceFormat: {
        type: "price",
        precision: chartPriceDigits(chartData.at(-1)?.close),
        minMove: 10 ** -chartPriceDigits(chartData.at(-1)?.close),
      },
    });
    const viewportKey = `${pair.apiSymbol}:${timeframe}`;
    if (chartData.length > 0 && runtime.viewportKey !== viewportKey) {
      runtime.chart.timeScale().fitContent();
      runtime.chart.timeScale().applyOptions({ rightOffset: 6 });
      runtime.viewportKey = viewportKey;
    }
  }, [chartData, pair.apiSymbol, timeframe]);

  // Apply the live candlestick before any overlay projects onto its timestamp.
  // lightweight-charts shares one time scale across series, so adding a line
  // point first can briefly expose a time index with no candlestick bar.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const latestPrice = Number.isFinite(pair.currentPrice) && pair.currentPrice > 0 ? pair.currentPrice : effectiveRunningCandle?.close;
    if (!latestPrice || latestPrice <= 0) return;
    const updatedBar = buildLiveCandlestickBar(runtime.runningCandle, effectiveRunningCandle, latestPrice);
    if (updatedBar) {
      runtime.candleSeries.update(updatedBar);
      runtime.runningCandle = updatedBar;
    }
    runtime.currentPriceLine.applyOptions({ price: latestPrice });
  }, [effectiveRunningCandle, pair.currentPrice]);

  // Effect 1 — analysis and official-history overlays. Live ticks never enter
  // these engines, and overlay refreshes never replace candlestick data.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    // Pivot levels are keyed to the Daily period, not the live tick — they
    // belong in this historical-data effect so they never repaint on price
    // ticks (spec §10.1), and only recompute when candles/records/settings
    // actually change.
    // Restore existing overlay handles before replacing the geometry that
    // owns them. The bridge for this pass is created after new trendlines.
    runtime.rendererBridge.reset();

    if (pivotSettings) {
      const pivotByPeriodId = new Map(
        (pivotRecords ?? []).map((record) => [record.effectivePeriodId, record]),
      );
      const pivotCandles: ChartCandle[] = baseCandles.map((candle) => ({
        timeMs: candle.openTime,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      }));
      const points = getDailyPeriodId
        ? projectPivotsToChart(pivotCandles, pivotByPeriodId, getDailyPeriodId)
        : [];
      runtime.pivotAdapter.update(points, pivotSettings);
    }
    runtime.autoFibAdapter.update(autoFibSnapshot ?? null, autoFibVisibleRatios);
    runtime.ichimokuAdapter.update(baseCandles.map((candle) => spiderCandleFromBinance(candle, pair.symbol, timeframe)), ichimokuSnapshot ?? null);

    const activeSidekickOperations = sidekickOperations.some((operation) => operation.type === "CLEAR_SIDEKICK_SCOPE") ? [] : sidekickOperations;
    const sidekickEmphasizedIds = new Set(activeSidekickOperations.flatMap((operation) => operation.type === "EMPHASIZE_EXISTING" || operation.type === "TEMPORARY_REFERENCE" ? [operation.objectId] : []));
    if (runtime.trendlinePulse) {
      window.clearInterval(runtime.trendlinePulse);
      runtime.trendlinePulse = undefined;
    }
    for (const series of runtime.trendlineSeries) runtime.chart.removeSeries(series);
    runtime.trendlineSeries = [];
    runtime.trendlineStates.length = 0;
    const effectiveTrendlineSettings = trendlineSettings ?? DEFAULT_TRENDLINE_UI_SETTINGS;
    const limitedLines = selectTrendlineViewLines(trendlineOutput, effectiveTrendlineSettings);
    const liveProjection = buildTrendlineLiveProjection(
      trendlineOutput,
      effectiveTrendlineSettings,
      trendlineCursor,
      latestPriceRef.current ?? baseCandles.at(-1)?.close,
    );
    const renderedLines = liveProjection.lines;
    const pending = liveProjection.entries;
    setPendingEntries([...pending]);
    for (const priceLine of runtime.pendingEntryLines) runtime.candleSeries.removePriceLine(priceLine);
    runtime.pendingEntryLines = [];
    runtime.trendlineSeries = renderedLines.map((line) => {
      const objectId = `trendline:${trendlineOutput?.timeframe ?? ""}:${line.id}`;
      const baseLineWidth = line.width as 1 | 2 | 3 | 4;
      const series = runtime.chart.addSeries(LineSeries, { color: line.color, lineWidth: sidekickEmphasizedIds.has(objectId) ? 4 : baseLineWidth, lineStyle: line.dashed ? LineStyle.Dashed : LineStyle.Solid, priceLineVisible: false, lastValueVisible: false });
      series.setData([{ time: Math.floor(line.startTime / 1000) as UTCTimestamp, value: line.startPrice }, { time: Math.floor(line.endTime / 1000) as UTCTimestamp, value: line.endPrice }]);
      runtime.trendlineStates.push({ lineId: line.id, series, color: line.color, baseLineWidth, nearTouch: Boolean(line.nearTouch), supplemental: line.supplemental, objectId });
      return series;
    });
    runtime.trendlinePresentationKey = liveProjection.presentationKey;
    const trendlineHandles = new Map(
      runtime.trendlineStates
        .filter((state): state is typeof state & { objectId: string } => state.objectId !== undefined)
        .map((state) => [state.objectId, {
          emphasize: () => state.series.applyOptions({ lineWidth: 4, color: "#f8fafc" }),
          dim: () => state.series.applyOptions({ lineWidth: 1, color: "#475569" }),
          reset: () => state.series.applyOptions({ lineWidth: state.baseLineWidth, color: state.color }),
        }] as const),
    );
    runtime.rendererBridge = new SafeRendererPresentationBridge(new Map([
      ...runtime.autoFibAdapter.presentationHandles(),
      ...runtime.pivotAdapter.presentationHandles(),
      ...runtime.ichimokuAdapter.presentationHandles(),
      ...trendlineHandles,
    ]));
    for (const priceLine of runtime.annotationLines) runtime.candleSeries.removePriceLine(priceLine);
    runtime.annotationLines = [];
    const registry = new ChartObjectRegistry();
    const autoFibLayerVisible = Boolean(autoFibSnapshot) && (autoFibVisibleRatios === undefined || autoFibVisibleRatios.length > 0);
    for (const object of analysisSnapshot?.chartObjects ?? []) registry.register({
      ...object,
      automatic: true,
      pinned: false,
      locked: false,
      visibleByLayer:
        object.sourceEngine === "AUTO_FIB"
          ? autoFibLayerVisible
          : object.sourceEngine === "PIVOT"
            ? Boolean(pivotSettings?.enabled)
            // Trendline geometry is already rendered by its own line series. Keeping
            // its late worker results out of the annotation layer avoids duplicates.
            // Mark it visible so a Four-tab annotation emphasizes the original
            // geometry instead of drawing a duplicate horizontal reference.
            : object.sourceEngine === "AUTO_TRENDLINE"
              ? runtime.trendlineStates.some((state) => state.objectId === object.objectId)
              : true,
    });
    const selectedAnnotations = analysisSnapshot && validatePresentationScope(analysisSnapshot, pair.symbol, analysisSnapshot.primaryTimeframe) ? collisionFilteredLabels(selectTabAnnotations(analysisTab, analysisSnapshot, { registry, mobile: window.innerWidth < 640, presentation: presentationSettings, zoom: semanticZoom, pinnedIds: annotationSelection.pinned }), window.innerWidth, (annotation) => { const prices = { checkpoint: analysisSnapshot.priceMap.checkpoint, "target-x": analysisSnapshot.priceMap.targetX, "target-y": analysisSnapshot.priceMap.targetY, "target-z": analysisSnapshot.priceMap.targetZ, invalidation: analysisSnapshot.priceMap.invalidation, protected: analysisSnapshot.directionStructure.protectedLevel, poc: analysisSnapshot.participationLiquidity.poc, liquidity: analysisSnapshot.participationLiquidity.liquidityZones?.[0] }; const zone = chartZone(prices[annotation.id as keyof typeof prices]); return zone ? runtime.candleSeries.priceToCoordinate((zone.low + zone.high) / 2) : null; }) : [];
    setVisibleAnnotations(selectedAnnotations);
    const operations = materializeOperations(selectedAnnotations.filter((annotation) => runtime.visualHysteresis.retain(annotation.id, Math.max(0, baseCandles.length - 1), annotation.priority)));
    if (analysisSnapshot) buildPresentationDiagnostics(analysisSnapshot, selectedAnnotations.length, operations);
    runtime.overlayRenderState.reset();
    for (const operation of operations) if (operation.operation.type === "EMPHASIZE_EXISTING") { runtime.overlayRenderState.applyEmphasis(operation.operation.objectId); runtime.rendererBridge.emphasize(operation.operation.objectId); }

    const decisionFocus = presentationSettings?.mode !== "TEXT_ONLY" && operations.length > 0 && (analysisTab === "price" || analysisTab === "scenario");
    const explicitMinimal = presentationSettings?.mode === "MINIMAL" && presentationSettings.dimUnrelatedAutomaticObjects;
    if (decisionFocus || explicitMinimal) {
      runtime.overlayRenderState.applyMinimal(
        registry.list(),
        new Set(operations.map((operation) => operation.operation.objectId)),
      );
    }
    for (const object of registry.list()) if (runtime.overlayRenderState.get(object.objectId) === "DIMMED") runtime.rendererBridge.dim(object.objectId);
    for (const state of runtime.trendlineStates) { const renderState = state.objectId ? runtime.overlayRenderState.get(state.objectId) : "DEFAULT"; state.series.applyOptions({ lineWidth: renderState === "EMPHASIZED" ? 4 : renderState === "DIMMED" ? 1 : state.baseLineWidth, color: renderState === "DIMMED" ? "#475569" : state.color }); }
    const levelByCandidateId = { checkpoint: analysisSnapshot?.priceMap.checkpoint, "target-x": analysisSnapshot?.priceMap.targetX, "target-y": analysisSnapshot?.priceMap.targetY, "target-z": analysisSnapshot?.priceMap.targetZ, invalidation: analysisSnapshot?.directionStructure.invalidation, "alternative-checkpoint": analysisSnapshot?.decisionScenario.branches?.find((branch) => branch.type === "ALTERNATIVE")?.checkpoint, "alternative-target": analysisSnapshot?.decisionScenario.branches?.find((branch) => branch.type === "ALTERNATIVE")?.targetX, "alternative-invalidation": analysisSnapshot?.decisionScenario.branches?.find((branch) => branch.type === "ALTERNATIVE")?.invalidation, protected: analysisSnapshot?.directionStructure.protectedLevel, poc: analysisSnapshot?.participationLiquidity.poc, liquidity: analysisSnapshot?.participationLiquidity.liquidityZones?.[0] };
    runtime.annotationLines = operations.flatMap((entry) => {
      if (entry.operation.type === "EMPHASIZE_EXISTING") return [];
      const rawLevel = levelByCandidateId[entry.id as keyof typeof levelByCandidateId];
      if (!rawLevel) return [];
      const zone = "zone" in rawLevel ? rawLevel.zone : rawLevel;
      if (!zone || !Number.isFinite(zone.low) || !Number.isFinite(zone.high)) return [];
      const color = entry.id === "invalidation" || entry.id === "alternative-invalidation" ? "#ef4444" : entry.id === "target-x" || entry.id === "alternative-target" ? "#22c55e" : entry.id === "target-y" ? "#60a5fa" : entry.id === "target-z" ? "#a78bfa" : entry.id === "poc" ? "#e2e8f0" : entry.id === "liquidity" ? "#38bdf8" : "#fbbf24";
      return [runtime.candleSeries.createPriceLine({ price: (zone.low + zone.high) / 2, color, lineWidth: decisionLineWidth(entry.id), lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: entry.label ?? "Mức giá" })];
    });
    for (const priceLine of runtime.sidekickPriceLines) runtime.candleSeries.removePriceLine(priceLine);
    for (const series of runtime.sidekickGuideSeries) runtime.chart.removeSeries(series);
    runtime.sidekickPriceLines = [];
    runtime.sidekickGuideSeries = [];
    for (const objectId of sidekickEmphasizedIds) {
      runtime.overlayRenderState.applyEmphasis(objectId);
      runtime.rendererBridge.emphasize(objectId);
    }
    const sidekickFocusZones = new Map(activeSidekickOperations.flatMap((operation) => operation.type === "FOCUS_ZONE" ? [[operation.zoneId, operation] as const] : []));
    runtime.sidekickPriceLines = [...sidekickFocusZones.values()].map((operation) => {
      const color = operation.role === "ENTRY" ? "#fcd535" : operation.role === "INVALIDATION" ? "#f6465d" : operation.role === "DESTINATION" ? "#0ecb81" : "#60a5fa";
      return runtime.candleSeries.createPriceLine({ price: operation.zone.mid, color, lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `Sidekick · ${operation.label}` });
    });
    const lastChartPoint = chartData.at(-1);
    const previousChartPoint = chartData.at(-2);
    const stepSeconds = Math.max(1, Number(lastChartPoint?.time ?? 0) - Number(previousChartPoint?.time ?? 0));
    if (lastChartPoint) {
      for (const operation of activeSidekickOperations) {
        if (operation.type === "GUIDE_PATH") {
          const from = sidekickFocusZones.get(operation.fromZoneId);
          const to = sidekickFocusZones.get(operation.toZoneId);
          if (!from || !to) continue;
          const guide = runtime.chart.addSeries(LineSeries, { color: operation.side === "LONG" ? "#0ecb81" : "#f6465d", lineWidth: 2, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          guide.setData([
            { time: lastChartPoint.time, value: from.zone.mid },
            { time: (Number(lastChartPoint.time) + stepSeconds * 6) as UTCTimestamp, value: to.zone.mid },
          ]);
          runtime.sidekickGuideSeries.push(guide);
        }
        if (operation.type === "PROJECTED_PATH" && operation.points.length > 0) {
          const guide = runtime.chart.addSeries(LineSeries, { color: operation.side === "LONG" ? "#0ecb81" : "#f6465d", lineWidth: 2, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          guide.setData([
            { time: lastChartPoint.time, value: lastChartPoint.close },
            ...operation.points.map((point, index) => ({
              time: (Number(lastChartPoint.time) + stepSeconds * 4 * (index + 1)) as UTCTimestamp,
              value: point.zone.mid,
            })),
          ]);
          runtime.sidekickGuideSeries.push(guide);
        }
      }
    }
    runtime.pendingEntryLines = pending.map((entry) => runtime.candleSeries.createPriceLine({ price: entry.price, color: entry.type === "LONG" ? "#22c55e" : "#ef4444", lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `${entry.type === "LONG" ? "Canh mua" : "Canh bán"} · ${qualitativeStrength(entry.score)}` }));
    runtime.pendingEntryKey = liveProjection.entryKey;
    setTrendlineDetails(limitedLines.map((line) => {
      const score = line.score?.totalScore ?? 0;
      return { id: line.id, side: line.geometry.side, price: line.geometry.scaleMode === "LINEAR" ? line.geometry.slope * trendlineCursor.currentIndex + line.geometry.intercept : Math.exp(line.geometry.slope * trendlineCursor.currentIndex + line.geometry.intercept), score, supplemental: line.supplemental, confluenceCount: 0, confluenceSources: [] };
    }));
    syncTrendlinePulse(runtime, effectiveTrendlineSettings.pulseEnabled);
  }, [baseCandles, chartData, pair.apiSymbol, pair.symbol, timeframe, pivotRecords, pivotSettings, getDailyPeriodId, autoFibSnapshot, autoFibVisibleRatios, ichimokuSnapshot, trendlineOutput, trendlineCursor, analysisSnapshot, analysisTab, presentationSettings, annotationSelection.pinned, semanticZoom, sidekickOperations, trendlineSettings]);

  // Effect 2 — live Trendline presentation only. The engine remains bound to
  // closed candles; a forming-price tick only updates visual proximity and
  // pending-entry labels on the already-materialized geometry.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const effectiveTrendlineSettings = trendlineSettings ?? DEFAULT_TRENDLINE_UI_SETTINGS;
    const livePrice = Number.isFinite(pair.currentPrice) && pair.currentPrice > 0
      ? pair.currentPrice
      : effectiveRunningCandle?.close ?? baseCandles.at(-1)?.close;
    const liveProjection = buildTrendlineLiveProjection(
      trendlineOutput,
      effectiveTrendlineSettings,
      trendlineCursor,
      livePrice,
    );

    // A symbol/timeframe/settings/cursor transition rebuilds the geometry in
    // Effect 1. Never let a live tick mutate handles from another projection.
    if (runtime.trendlinePresentationKey !== liveProjection.presentationKey) return;

    const renderedById = new Map(liveProjection.lines.map((line) => [line.id, line] as const));
    for (const state of runtime.trendlineStates) {
      const rendered = renderedById.get(state.lineId);
      if (!rendered) continue;
      state.nearTouch = Boolean(rendered.nearTouch);
      state.baseLineWidth = rendered.width as 1 | 2 | 3 | 4;
      const renderState = state.objectId ? runtime.overlayRenderState.get(state.objectId) : "DEFAULT";
      if (renderState === "DEFAULT") {
        state.series.applyOptions({ lineWidth: state.baseLineWidth, color: state.color });
      }
    }

    if (runtime.pendingEntryKey !== liveProjection.entryKey) {
      for (const priceLine of runtime.pendingEntryLines) runtime.candleSeries.removePriceLine(priceLine);
      runtime.pendingEntryLines = liveProjection.entries.map((entry) => runtime.candleSeries.createPriceLine({ price: entry.price, color: entry.type === "LONG" ? "#22c55e" : "#ef4444", lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `${entry.type === "LONG" ? "Canh mua" : "Canh bán"} · ${qualitativeStrength(entry.score)}` }));
      runtime.pendingEntryKey = liveProjection.entryKey;
      setPendingEntries([...liveProjection.entries]);
    }

    syncTrendlinePulse(runtime, effectiveTrendlineSettings.pulseEnabled);
  }, [baseCandles, effectiveRunningCandle?.close, pair.currentPrice, trendlineCursor, trendlineOutput, trendlineSettings]);

  if (baseCandles.length === 0) {
    return (
      <div className="flex min-h-[20rem] items-center justify-center px-6 text-center sm:min-h-[520px] lg:min-h-[620px]">
        <p className="text-sm text-muted-foreground">
          {loading ? "Đang tải dữ liệu nến Binance…" : "Chưa có dữ liệu nến"}
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-[clamp(20rem,42svh,32.5rem)] w-full sm:h-[520px] lg:h-[620px]" role="region" aria-label={`Biểu đồ nến ${pair.symbol}`}>
      <div ref={hostRef} className="h-full w-full" onClick={() => { const runtime = runtimeRef.current; if (runtime) setAnnotationSelection({ id: runtime.overlayInteraction.clearSelection().selectedId, pinned: runtime.overlayInteraction.snapshot().pinnedIds }); }} />
      {visibleAnnotations.length > 0 && <div className="pointer-events-none absolute inset-0 z-10">{visibleAnnotations.map((annotation) => <button style={annotation.labelPlacement ? { top: annotation.labelPlacement.top, [annotation.labelPlacement.side]: 12 } : undefined} key={annotation.id} type="button" onPointerDown={(event) => { const target = event.currentTarget; const timer = window.setTimeout(() => { const runtime = runtimeRef.current; if (runtime) { const next = runtime.overlayInteraction.togglePin(annotation.id); setAnnotationSelection({ id: next.selectedId ?? annotation.id, pinned: next.pinnedIds }); } longPressTimers.current.delete(annotation.id); }, 450); longPressTimers.current.set(annotation.id, timer); target.setPointerCapture?.(event.pointerId); }} onPointerUp={() => { const timer = longPressTimers.current.get(annotation.id); if (timer !== undefined) window.clearTimeout(timer); longPressTimers.current.delete(annotation.id); }} onPointerCancel={() => { const timer = longPressTimers.current.get(annotation.id); if (timer !== undefined) window.clearTimeout(timer); longPressTimers.current.delete(annotation.id); }} onPointerLeave={() => { const timer = longPressTimers.current.get(annotation.id); if (timer !== undefined) window.clearTimeout(timer); longPressTimers.current.delete(annotation.id); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); const runtime = runtimeRef.current; if (runtime) { const next = runtime.overlayInteraction.select(annotation.id); setAnnotationSelection({ id: next.selectedId, pinned: next.pinnedIds }); } } }} onClick={(event) => { event.stopPropagation(); const runtime = runtimeRef.current; if (!runtime) return; const current = runtime.overlayInteraction.snapshot(); const next = current.selectedId === annotation.id ? runtime.overlayInteraction.togglePin(annotation.id) : runtime.overlayInteraction.select(annotation.id); setAnnotationSelection({ id: next.selectedId, pinned: next.pinnedIds }); }} className={`pointer-events-auto absolute rounded-[4px] border px-2 py-1 text-[10px] shadow-sm ${annotationSelection.id === annotation.id ? "border-[#fcd535] bg-[#3d3215] text-[#fff3b0]" : annotationSelection.pinned.has(annotation.id) ? "border-[#60a5fa] bg-[#162538] text-[#c7ddff]" : annotationTone(annotation.id)}`}>{annotation.label}{annotationSelection.pinned.has(annotation.id) ? " 📌" : ""}</button>)}</div>}
      {annotationSelection.id && <div className="pointer-events-none absolute right-3 top-20 z-10 max-w-[55%] rounded border border-[#2b3139] bg-[#111318]/95 px-2 py-1 text-[10px] text-[#b7bdc6]">{visibleAnnotations.find((annotation) => annotation.id === annotationSelection.id)?.label ?? annotationSelection.id} · {visibleAnnotations.find((annotation) => annotation.id === annotationSelection.id)?.operation.type === "EMPHASIZE_EXISTING" ? "đang làm nổi đường gốc" : "mốc tham khảo tạm"} · chạm lại để giữ</div>}
      <div aria-label="Giá mark cập nhật theo thời gian thực" className="pointer-events-none absolute left-3 top-3 z-10 rounded-[3px] border border-[#2b3139] bg-[#181a20]/90 px-2 py-1 font-mono text-[10px] text-[#b7bdc6]">{pair.symbol} · Mark live {pair.currentPrice.toLocaleString("en-US", { maximumFractionDigits: 8 })}</div>
      <div className="pointer-events-auto absolute bottom-3 left-3 z-10 w-[min(22rem,calc(100%-1.5rem))] rounded-[5px] border border-[#2b3139] bg-[#181a20]/95 text-xs shadow-lg">
        <button type="button" onClick={() => setShowTrendlineDetails((open) => !open)} className="flex w-full items-center justify-between gap-3 px-3 py-2 font-medium text-[#eaecef]"><span className="truncate">Đường hỗ trợ và kháng cự <span className="ml-1 text-[9px] font-normal text-[#848e9c]">{trendlineOutput?.engineVersion === "V1_FALLBACK" ? "V1 fallback" : trendlineOutput?.engineVersion === "V2" ? "V2" : "đang chờ"}</span></span><span className="shrink-0 text-[10px] text-[#fcd535]">{showTrendlineDetails ? "Ẩn" : "Xem"}</span></button>
        {showTrendlineDetails && <div className="grid max-h-36 gap-1 overflow-y-auto border-t border-white/10 p-2 sm:grid-cols-2">{trendlineDetails.map((line, index) => <div key={line.id} className="rounded bg-white/[0.04] px-2 py-1.5"><div className="flex items-center justify-between"><span className={line.supplemental ? "text-orange-400" : "text-white"}>{index + 1}. {line.side === "LOWER" ? "Hỗ trợ" : "Kháng cự"}{line.supplemental ? " · Đường phụ" : ""}</span><strong className="text-amber-300">{qualitativeStrength(line.score)}</strong></div><div className="mt-0.5 text-[10px] leading-4 text-slate-400">Hiện ở <span className="font-mono text-white">{line.price.toLocaleString("en-US", { maximumFractionDigits: chartPriceDigits(line.price) })}</span> · đã có phản ứng giá tại đây · nguồn hỗ trợ: {line.confluenceCount ? line.confluenceSources.map(plainTradingText).join(", ") : "chưa có thêm"}</div></div>)}</div>}
      </div>
    </div>
  );
}