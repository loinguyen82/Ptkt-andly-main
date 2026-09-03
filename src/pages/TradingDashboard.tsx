import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useFuturesContracts } from "@/features/market/useFuturesContracts";
import { useMarketData } from "@/features/market/useMarketData";
import { useMarketScanner } from "@/features/scanner/useMarketScanner";
import type { ScannerTabResult } from "@/features/dashboardTabs";
import { averageVolume as calculateAverageVolume, classifyRsi, selectedMarketPair } from "@/features/analysis/marketAnalysis";
import { DEFAULT_TRENDLINE_UI_SETTINGS, loadTrendlineUiSettings, saveTrendlineUiSettings, type TrendlineUiSettings } from "@/trendlineSettings";
import {
  BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
  type BinanceFuturesKline,
} from "@/api/binanceFutures";
import CandlestickChart from "@/components/CandlestickChart";
import TimeframeSelector from "@/components/TimeframeSelector";
import { useTimeframeReactionLevels } from "@/features/analysis/useTimeframeReactionLevels";
import { dailyPivotIchimokuExternalLevels } from "@/features/analysis/ichimokuExternalLevels";
import TradingHeader from "@/components/TradingHeader";
import AnalysisStatusBadge from "@/components/AnalysisStatusBadge";
import FourTabAnalysisPanel from "@/components/FourTabAnalysisPanel";
import {
  timeframes,
  contractFromTradingPair,
  tradingPairs,
  type Timeframe,
  type TradingPair,
} from "@/data/tradingData";
import {
  calculateMacd,
  calculateRsi,
} from "./referenceMarket";
import {
  dailyBarsFromFuturesKlines,
  getBinanceDailyPeriodId,
} from "@/pivot-engine/binance-daily-adapter";
import {
  buildCurrentDailyPivotRecords,
  DEFAULT_PIVOT_SETTINGS,
  buildDailyPivotRecords,
} from "@/pivot-engine";
import { fibConfluenceEngine, type FibConfluenceConfig } from "@/confluence";
import { useTrendlineAnalysis } from "@/features/analysis/useTrendlineAnalysis";
import { buildOtherTimeframeFibConfluenceSources } from "@/features/analysis/mtfFibConfluence";
import { buildMtfStructureRoleContext, structureDirection } from "@/integration/mtf-role-context";
import { AsOfMtfCoordinator } from "@/integration/mtf-coordinator";
import { SnapshotRegistry } from "@/runtime/snapshot-registry";
import { publishConfirmedCandleSnapshot } from "@/runtime/mtf-snapshot-publisher";
import { publishConfirmedStructureSnapshot } from "@/runtime/mtf-structure-publisher";
import { closedKlines, isMtfMarketDataReadyFor, isMtfTimeframeFresh, type MtfTimeframes, useMtfMarketData } from "@/features/market/useMtfMarketData";
import { resolveMtfTimeframes } from "@/features/market/mtf-timeframe-policy";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS, type AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import { loadAnalysisSources, loadPresentationSettings, saveAnalysisSources, savePresentationSettings } from "@/presentation/presentation-storage";
import { DEFAULT_PRESENTATION_SETTINGS, type PresentationSettings } from "@/presentation/presentation-settings";
import { FourTabAnalysisOrchestrator } from "@/integration/orchestrator-v2";
import type { DataCoverage, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { resolveMtfCoverage } from "@/integration/mtf-coverage";
import { FourTabSnapshotRuntime } from "@/runtime/four-tab-snapshot-runtime";
import type { CompactAnalysisTabId } from "@/components/analysis-tab-model";
import type { SidekickChartOperation, SidekickReactionLevel } from "@/sidekick/types";
import type { SidekickWorkspaceContext } from "@/sidekick/workspace-context";
import {
  filterSidekickReactionLevelsByAnalysisSources,
  filterSidekickWorkspaceByAnalysisSources,
} from "@/sidekick/analysis-source-policy";
import { loadSidekickModel, saveSidekickModel, type SidekickModelId } from "@/sidekick/model-catalog";
import { spiderCandleFromBinance } from "@/spidertrend-ichimoku/binance-adapter";
import { MultiTimeframeIchimokuManager } from "@/spidertrend-ichimoku/mtf/manager";
import { useConfirmedAlerts } from "@/alerts/use-confirmed-alerts";
import AppBottomNavigation, { type AppDestination } from "@/components/AppBottomNavigation";
import {
  autoFibEngine,
  defaultProfile,
  defaultStructuralProfile,
  DEFAULT_FIB_RATIOS,
  nextOppositeStructuralPoint,
  type AutoFibSnapshot,
} from "@/auto-fib";
import { Settings2 } from "lucide-react";
import { loadDashboardAnalysisTab, loadDashboardChartMode, saveDashboardAnalysisTab, saveDashboardChartMode } from "./dashboard-preferences";
import { currentBinanceDailyPivotPeriod, dailyPivotRolloverRetryDelay, delayUntilNextBinanceDailyRollover } from "./daily-pivot-period";
import { buildTradePlanView, type TradePlanDemoPrefill } from "@/features/trade-plan/planViewModel";
import { useTradePlanHistory } from "@/features/trade-plan/useTradePlanHistory";
import { useMarketNews } from "@/features/market-news/useMarketNews";
import type { DashboardToolTabId } from "./dashboard/DashboardToolContent";

const SidekickPanel = lazy(() => import("@/components/SidekickPanel"));
const DashboardToolContent = lazy(() => import("./dashboard/DashboardToolContent"));

function ToolPanelFallback() {
  return <div role="status" className="flex min-h-48 items-center justify-center px-4 text-xs text-[#848e9c]">Dang mo cong cu...</div>;
}
const FIB_CONFLUENCE_CONFIG: FibConfluenceConfig = {
  minimumScore: 1.1,
  minimumFamilies: 1,
  diversityWeight: 0.2,
  sourceWeights: { pivot: 1, "support-resistance": 1, ichimoku: 1, trendline: 1, channel: 1, "supply-demand": 1, "market-target": 1, "pending-order": 1, "bank-level": 1, "previous-high-low": 1, "other-timeframe-fib": 1 },
  tolerance: { tickMultiple: 5, basisPoints: 8 },
};

const fallbackContracts = tradingPairs.map(contractFromTradingPair);

export default function TradingDashboard() {
  const { contracts, selectedContract, setSelectedContract, contractsLoading, contractsError, retryContracts } = useFuturesContracts({ fallbackContracts });
  const [timeframe, setTimeframe] = useState<Timeframe>("4H");
  const market = useMarketData(selectedContract, timeframe);
  const mtfTimeframes = useMemo<MtfTimeframes>(() => resolveMtfTimeframes(timeframe), [timeframe]);
  const mtfMarket = useMtfMarketData(selectedContract, mtfTimeframes);
  const mtfMarketReady = isMtfMarketDataReadyFor(mtfMarket, selectedContract.apiSymbol, mtfTimeframes);
  const { marketPair, marketLoading, marketError, marketWarning, retryMarket, refreshDailyKlines, klines, ticker, socketConnected, premiumIndex, openInterest, longShortRatio, lastUpdated, dailyKlines } = market;
  const { timeframeReactionLevels, timeframeReactionLoading, timeframeReactionFailed } = useTimeframeReactionLevels(selectedContract, timeframe);
  const sidekickReactionLevels = useMemo<readonly SidekickReactionLevel[]>(() => timeframes.flatMap((reactionTimeframe) => {
    const levels = timeframeReactionLevels[reactionTimeframe];
    return ([
      ["LONG", levels?.long],
      ["SHORT", levels?.short],
    ] as const).flatMap(([side, level]) => {
      if (!level || !Number.isSafeInteger(level.asOfCloseTime) || level.asOfCloseTime! < 0) return [];
      return [{
        id: `${reactionTimeframe}:${side}:${level.sourceKind}:${level.sourceObjectId}`,
        timeframe: reactionTimeframe,
        side,
        price: level.price,
        strengthScore: level.score,
        touches: level.touches,
        confirmedReactions: level.confirmedReactions,
        distancePercent: level.distancePercent,
        sourceKind: level.sourceKind,
        sourceObjectId: level.sourceObjectId,
        asOfCloseTime: level.asOfCloseTime!,
        isProbability: false as const,
      }];
    });
  }), [timeframeReactionLevels]);
  const [activeTab, setActiveTab] = useState<DashboardToolTabId>("market");
  const scanner = useMarketScanner(contracts);
  const marketNews = useMarketNews(selectedContract.displaySymbol, { enabled: activeTab === "news" });
  const { scannerResults, scannerProgress, scannerRunning, scannerError, scannerNotice, scanMarket, cancelMarketScan } = scanner;
  const [analysisTab, setAnalysisTab] = useState<CompactAnalysisTabId>(loadDashboardAnalysisTab);
  const [activeDestination, setActiveDestination] = useState<AppDestination>("chart");
  const [sidekickOperations, setSidekickOperations] = useState<readonly SidekickChartOperation[]>([]);
  const [chartMode, setChartMode] = useState<"simple" | "full">(loadDashboardChartMode);
  const [showPairSelector, setShowPairSelector] = useState(false);
  const [pivotSettings, setPivotSettings] = useState(DEFAULT_PIVOT_SETTINGS);
  const [autoFibSnapshot, setAutoFibSnapshot] = useState<AutoFibSnapshot | null>(null);
  const [trendlineSettings, setTrendlineSettings] = useState<TrendlineUiSettings>(() => loadTrendlineUiSettings());
  const [fibDisplayMode, setFibDisplayMode] = useState<"confluence-only" | "all-levels">("confluence-only");
  const [analysisSources, setAnalysisSources] = useState<AnalysisSourceSettings>(() => loadAnalysisSources(DEFAULT_ANALYSIS_SOURCE_SETTINGS));
  const [presentationSettings, setPresentationSettings] = useState<PresentationSettings>(() => loadPresentationSettings(DEFAULT_PRESENTATION_SETTINGS));
  const [sidekickProviderKey, setSidekickProviderKey] = useState("");
  const [sidekickModel, setSidekickModel] = useState<SidekickModelId>(() => loadSidekickModel());
  const [demoPlanPrefill, setDemoPlanPrefill] = useState<TradePlanDemoPrefill>();
  const [dailyPivotPeriod, setDailyPivotPeriod] = useState(() => currentBinanceDailyPivotPeriod(Date.now()));
  const filteredSidekickReactionLevels = useMemo(
    () => filterSidekickReactionLevelsByAnalysisSources(sidekickReactionLevels, analysisSources),
    [analysisSources, sidekickReactionLevels],
  );
  const mtfRegistry = useMemo(() => new SnapshotRegistry(), []);
  const [mtfRegistryRevision, setMtfRegistryRevision] = useState(0);
  const mtfCoordinator = useMemo(
    () => new AsOfMtfCoordinator(mtfRegistry, mtfTimeframes),
    [mtfRegistry, mtfTimeframes],
  );
  useEffect(() => { saveTrendlineUiSettings(trendlineSettings); }, [trendlineSettings]);
  useEffect(() => { saveDashboardAnalysisTab(analysisTab); }, [analysisTab]);
  useEffect(() => { saveDashboardChartMode(chartMode); }, [chartMode]);
  useEffect(() => { saveAnalysisSources(analysisSources); }, [analysisSources]);
  useEffect(() => { savePresentationSettings(presentationSettings); }, [presentationSettings]);
  useEffect(() => { saveSidekickModel(sidekickModel); }, [sidekickModel]);
  useEffect(() => { setSidekickOperations([]); }, [selectedContract.apiSymbol, timeframe]);
  useEffect(() => {
    let rolloverTimer: number | undefined;
    let rolloverRefreshTimer: number | undefined;
    let disposed = false;

    const schedule = () => {
      const now = Date.now();
      rolloverTimer = window.setTimeout(() => {
        if (disposed) return;
        setDailyPivotPeriod(currentBinanceDailyPivotPeriod(Date.now()));
        refreshDailyKlines();
        if (rolloverRefreshTimer !== undefined) window.clearTimeout(rolloverRefreshTimer);
        rolloverRefreshTimer = window.setTimeout(() => {
          if (!disposed) refreshDailyKlines();
        }, dailyPivotRolloverRetryDelay(BINANCE_REST_CLOSE_SAFETY_MARGIN_MS));
        schedule();
      }, delayUntilNextBinanceDailyRollover(now) + 1);
    };

    setDailyPivotPeriod(currentBinanceDailyPivotPeriod(Date.now()));
    schedule();
    return () => {
      disposed = true;
      if (rolloverTimer !== undefined) window.clearTimeout(rolloverTimer);
      if (rolloverRefreshTimer !== undefined) window.clearTimeout(rolloverRefreshTimer);
    };
  }, [refreshDailyKlines, selectedContract.apiSymbol]);
  useEffect(() => {
    if (import.meta.env.DEV && mtfMarketReady && mtfMarket.missing.length > 0) {
      console.warn("MTF market data is incomplete", { identity: mtfMarket.identity.key, missing: mtfMarket.missing });
    }
  }, [mtfMarket.identity.key, mtfMarket.missing, mtfMarketReady]);
  useEffect(() => {
    if (!mtfMarketReady) return;
    const primaryCutoff = closedKlines(klines).at(-1)?.closeTime;
    if (primaryCutoff === undefined) return;
    const published = [
      publishConfirmedCandleSnapshot(mtfRegistry, selectedContract.displaySymbol, mtfTimeframes.lower, mtfMarket.lower, primaryCutoff),
      publishConfirmedCandleSnapshot(mtfRegistry, selectedContract.displaySymbol, mtfTimeframes.primary, klines, primaryCutoff),
      publishConfirmedCandleSnapshot(mtfRegistry, selectedContract.displaySymbol, mtfTimeframes.higher, mtfMarket.higher, primaryCutoff),
      publishConfirmedStructureSnapshot(mtfRegistry, selectedContract.displaySymbol, mtfTimeframes.lower, mtfMarket.lower, selectedContract.tickSize, primaryCutoff),
      publishConfirmedStructureSnapshot(mtfRegistry, selectedContract.displaySymbol, mtfTimeframes.primary, klines, selectedContract.tickSize, primaryCutoff),
      publishConfirmedStructureSnapshot(mtfRegistry, selectedContract.displaySymbol, mtfTimeframes.higher, mtfMarket.higher, selectedContract.tickSize, primaryCutoff),
    ].some(Boolean);
    // Registry publication is imperative. Advance a React revision so the
    // as-of coordinator resolves the snapshots in the following render.
    if (published) setMtfRegistryRevision((revision) => revision + 1);
  }, [klines, mtfMarket, mtfMarketReady, mtfRegistry, mtfTimeframes, selectedContract.displaySymbol, selectedContract.tickSize]);
  const selectedPair = useMemo(() => {
    return selectedMarketPair(marketPair, selectedContract, ticker, tradingPairs[0]);
  }, [marketPair, selectedContract, ticker]);
  const dailyPivotRecords = useMemo(() => {
    const dailyBars = dailyBarsFromFuturesKlines(selectedContract, dailyKlines, dailyPivotPeriod.effectiveFromMs);
    const historical = buildDailyPivotRecords(dailyBars, pivotSettings.method);
    const current = buildCurrentDailyPivotRecords(dailyBars, dailyPivotPeriod, pivotSettings.method);
    // A just-closed Daily bar may arrive during the rollover refetch. It is
    // historical only when its effective period precedes the one currently on
    // screen; the derived record owns today's effective period.
    return [...historical.filter((record) => record.effectivePeriodId !== dailyPivotPeriod.effectivePeriodId), ...current]
      .sort((left, right) => left.effectiveFromMs - right.effectiveFromMs);
  }, [dailyKlines, dailyPivotPeriod, pivotSettings.method, selectedContract]);
  const currentPivotRecord = useMemo(() => {
    return dailyPivotRecords.find(
      (record) => record.effectivePeriodId === dailyPivotPeriod.effectivePeriodId,
    );
  }, [dailyPivotPeriod.effectivePeriodId, dailyPivotRecords]);
  const rsi = useMemo(() => calculateRsi(klines), [klines]);
  const ichimokuMtfManager = useMemo(() => new MultiTimeframeIchimokuManager(), []);
  const fourTabOrchestrator = useMemo(() => new FourTabAnalysisOrchestrator(), []);
  const fourTabRuntime = useMemo(() => new FourTabSnapshotRuntime(), []);
  const ichimokuExternalLevels = useMemo(
    () => dailyPivotIchimokuExternalLevels(currentPivotRecord),
    [currentPivotRecord],
  );
  const ichimokuSnapshot = useMemo(() => {
    const now = Date.now();
    const primaryCutoff = closedKlines(klines, now).at(-1)?.closeTime;
    if (primaryCutoff === undefined) return null;
    const convert = (candles: readonly BinanceFuturesKline[], targetTimeframe: Timeframe) => closedKlines(candles, primaryCutoff)
      .map((candle) => spiderCandleFromBinance(candle, selectedContract.displaySymbol, targetTimeframe, primaryCutoff));
    const primaryCandles = convert(klines, timeframe);
    if (!primaryCandles.length) return null;
    const seeds = [] as Parameters<MultiTimeframeIchimokuManager["seedMany"]>[1][number][];
    if (mtfMarketReady) {
      if (mtfTimeframes.lower !== timeframe) {
        const lowerCandles = convert(mtfMarket.lower, mtfTimeframes.lower);
        if (lowerCandles.length) seeds.push({ timeframe: mtfTimeframes.lower, candles: lowerCandles, tickSize: selectedContract.tickSize });
      }
      if (mtfTimeframes.higher !== timeframe && mtfTimeframes.higher !== mtfTimeframes.lower) {
        const higherCandles = convert(mtfMarket.higher, mtfTimeframes.higher);
        if (higherCandles.length) seeds.push({ timeframe: mtfTimeframes.higher, candles: higherCandles, tickSize: selectedContract.tickSize });
      }
    }
    seeds.push({ timeframe, candles: primaryCandles, externalLevels: ichimokuExternalLevels, tickSize: selectedContract.tickSize });
    return ichimokuMtfManager.seedMany(selectedContract.displaySymbol, seeds).get(timeframe) ?? null;
  }, [ichimokuExternalLevels, ichimokuMtfManager, klines, mtfMarket, mtfMarketReady, mtfTimeframes, selectedContract.displaySymbol, selectedContract.tickSize, timeframe]);
  const fibInput = trendlineSettings.drawingInput === "BODY" ? "body" as const : "wick" as const;
  const evaluatedAutoFib = useMemo(() => autoFibEngine.evaluate({
    instrument: { symbol: selectedContract.apiSymbol, tickSize: selectedContract.tickSize, displayDecimals: selectedContract.pricePrecision },
    timeframe,
    candles: klines.map((candle) => ({ time: candle.openTime, open: candle.open, high: candle.high, low: candle.low, close: candle.close, isClosed: candle.isClosed === true })),
    profile: defaultProfile(trendlineSettings.analysisType),
    structuralProfile: defaultStructuralProfile(trendlineSettings.analysisType, timeframe),
    input: fibInput,
    inputDetectionMode: "source-native",
    orientation: "endpoint-zero",
    completionPolicy: nextOppositeStructuralPoint,
    currentBarPolicy: "closed-bars-only",
    ratios: DEFAULT_FIB_RATIOS,
  }, autoFibSnapshot), [fibInput, klines, selectedContract.apiSymbol, selectedContract.pricePrecision, selectedContract.tickSize, timeframe, autoFibSnapshot, trendlineSettings.analysisType]);
  const activeAutoFibSnapshot = evaluatedAutoFib.snapshot;
  const ichimokuLevels = useMemo(() => {
    if (!ichimokuSnapshot) return [];
    return [ichimokuSnapshot.ichimoku.tenkanRaw.at(-1), ichimokuSnapshot.ichimoku.kijunRaw.at(-1)]
      .filter((price): price is number => price !== undefined);
  }, [ichimokuSnapshot]);
  const trendlineRequest = useMemo(() => ({
    symbol: selectedContract.displaySymbol,
    timeframe,
    tickSize: selectedContract.tickSize,
    klines,
    pivotRecord: currentPivotRecord,
    ichimokuLevels,
    drawingInput: trendlineSettings.drawingInput,
    analysisType: trendlineSettings.analysisType,
  }), [currentPivotRecord, ichimokuLevels, klines, selectedContract.displaySymbol, selectedContract.tickSize, timeframe, trendlineSettings.analysisType, trendlineSettings.drawingInput]);
  const trendlineAnalysis = useTrendlineAnalysis(trendlineRequest);
  const otherTimeframeFibSources = useMemo(() => {
    if (!mtfMarketReady) return [];
    const series = [
      ...(mtfTimeframes.lower !== timeframe ? [{ timeframe: mtfTimeframes.lower, candles: mtfMarket.lower }] : []),
      ...(mtfTimeframes.higher !== timeframe && mtfTimeframes.higher !== mtfTimeframes.lower
        ? [{ timeframe: mtfTimeframes.higher, candles: mtfMarket.higher }]
        : []),
    ];
    return buildOtherTimeframeFibConfluenceSources(
      timeframe,
      {
        symbol: selectedContract.apiSymbol,
        tickSize: selectedContract.tickSize,
        displayDecimals: selectedContract.pricePrecision,
      },
      series,
      fibInput,
      trendlineSettings.analysisType,
    );
  }, [fibInput, mtfMarket.higher, mtfMarket.lower, mtfMarketReady, mtfTimeframes.higher, mtfTimeframes.lower, selectedContract.apiSymbol, selectedContract.pricePrecision, selectedContract.tickSize, timeframe, trendlineSettings.analysisType]);
  const fibPolicySources = useMemo(
    () => [...trendlineAnalysis.pivotSources, ...trendlineAnalysis.ichimokuSources, ...otherTimeframeFibSources],
    [otherTimeframeFibSources, trendlineAnalysis.ichimokuSources, trendlineAnalysis.pivotSources],
  );
  const fibConfluence = useMemo(() => {
    if (!activeAutoFibSnapshot) return null;
    return fibConfluenceEngine.evaluate(activeAutoFibSnapshot, fibPolicySources, FIB_CONFLUENCE_CONFIG, selectedContract.tickSize);
  }, [activeAutoFibSnapshot, fibPolicySources, selectedContract.tickSize]);
  const fibVisibleRatios = fibDisplayMode === "all-levels" ? undefined : fibConfluence?.visibleRatios ?? [];
  const chartTrendlineSettings = useMemo(() => chartMode === "simple"
    ? { ...trendlineSettings, primaryLineCount: Math.min(2, trendlineSettings.primaryLineCount), supplementalLines: false, pulseEnabled: false }
    : trendlineSettings, [chartMode, trendlineSettings]);
  // "Simple" hides supporting engine layers, but it must not silently change
  // the selected four-tab presentation policy. The default policy stays
  // HIGHLIGHT, as required by the chart overlay contract.
  const chartPresentationSettings = presentationSettings;
  useEffect(() => {
    if (activeAutoFibSnapshot?.snapshotId !== autoFibSnapshot?.snapshotId) {
      setAutoFibSnapshot(activeAutoFibSnapshot);
    }
  }, [activeAutoFibSnapshot, autoFibSnapshot]);
  const macd = useMemo(() => calculateMacd(klines), [klines]);
  const fourTabSnapshot = useMemo(() => {
    // Re-resolve the imperative registry after a publication completes.
    void mtfRegistryRevision;
    const closed = closedKlines(klines);
    if (!closed.length) return null;
    const mtfSnapshots = mtfCoordinator
      .resolve<import("@/engines/structure-hierarchy").StructureSnapshot>("STRUCTURE_HIERARCHY", selectedContract.displaySymbol, closed.at(-1)!.closeTime)
      .map((item) => item.role === "PRIMARY_THESIS" || isMtfTimeframeFresh(mtfMarket, item.timeframe as Timeframe)
        ? item
        : { ...item, snapshot: null });
    const resolvedMtf = resolveMtfCoverage(mtfSnapshots, timeframe);
    const primaryStructure = resolvedMtf.primarySnapshot?.payload;
    const primaryDirection = structureDirection(primaryStructure);
    const mtfRole = buildMtfStructureRoleContext(primaryDirection, resolvedMtf.lowerSnapshot?.payload, resolvedMtf.higherSnapshot?.payload);
    const counterTrend = mtfRole.counterTrend;
    const mtfCoverage: DataCoverage = { ...resolvedMtf.coverage, mtfContext: { lowerTiming: resolvedMtf.lowerSnapshot && mtfRole.lowerTiming !== "NEUTRAL" ? "AVAILABLE" : "MISSING", higherRegime: resolvedMtf.higherSnapshot && mtfRole.higherRegime !== "NEUTRAL" ? "AVAILABLE" : "MISSING", counterTrend } };
    const lowerCandles = closedKlines(mtfMarket.lower, closed.at(-1)!.closeTime);
    const result = fourTabRuntime.analyze(() => fourTabOrchestrator.analyze({ symbol: selectedContract.displaySymbol, timeframe, timeframeRole: "PRIMARY_THESIS", candles: klines.map((candle) => ({ openTime: candle.openTime, closeTime: candle.closeTime, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: candle.volume, closed: candle.isClosed === true })), asOfCloseTime: closed.at(-1)!.closeTime, tickSize: selectedContract.tickSize }, { fib: activeAutoFibSnapshot, pivot: currentPivotRecord, trendline: trendlineAnalysis.output, ichimoku: ichimokuSnapshot, lowerCandles: lowerCandles.map((candle) => ({ openTime: candle.openTime, closeTime: candle.closeTime, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: candle.volume, closed: true })) }, analysisSources, mtfCoverage));
    return result?.symbol === selectedContract.displaySymbol && result.primaryTimeframe === timeframe ? result : null;
  }, [fourTabOrchestrator, fourTabRuntime, activeAutoFibSnapshot, analysisSources, currentPivotRecord, ichimokuSnapshot, klines, mtfCoordinator, mtfMarket, mtfRegistryRevision, selectedContract.displaySymbol, selectedContract.tickSize, timeframe, trendlineAnalysis.output]);
  const fourTabAnalysisError = fourTabRuntime.lastError();
  const currentTradePlan = useMemo(
    () => fourTabSnapshot ? buildTradePlanView(fourTabSnapshot, selectedPair.currentPrice) : undefined,
    [fourTabSnapshot, selectedPair.currentPrice],
  );
  const tradePlanHistory = useTradePlanHistory(currentTradePlan?.event);
  useEffect(() => {
    if (import.meta.env.DEV && fourTabAnalysisError) {
      console.warn("Four-tab analysis kept the previous valid snapshot", fourTabAnalysisError);
    }
  }, [fourTabAnalysisError]);
  const alerts = useConfirmedAlerts(fourTabAnalysisError ? null : fourTabSnapshot);
  const recentVolume = klines.at(-1)?.volume;
  const sidekickWorkspaceContext = useMemo<SidekickWorkspaceContext | null>(() => {
    if (activeDestination !== "sidekick") return null;
    const latestClosed = closedKlines(klines).at(-1);
    if (!latestClosed || selectedPair.currentPrice <= 0) return null;
    const series = (seriesTimeframe: Timeframe, source: readonly BinanceFuturesKline[], limit: number) => ({
      timeframe: seriesTimeframe,
      candles: source.slice(-limit).map((candle) => ({
        openTime: candle.openTime,
        closeTime: candle.closeTime,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        volume: candle.volume,
        closed: candle.isClosed === true,
      })),
    });
    const ichimoku = ichimokuSnapshot?.ichimoku;
    const futureSpanA = ichimoku?.futureSpanA.at(-1);
    const futureSpanB = ichimoku?.futureSpanB.at(-1);
    const zone = (value: { low: number; high: number } | undefined) => value && Number.isFinite(value.low) && Number.isFinite(value.high)
      ? { low: value.low, high: value.high }
      : undefined;
    const cluster = (value: LevelCluster | undefined) => {
      if (!value) return undefined;
      const mappedZone = zone(value.zone);
      if (!mappedZone) return undefined;
      return {
        zone: mappedZone,
        ...(Number.isFinite(value.strengthScore) ? { strengthScore: value.strengthScore } : {}),
        ...(Number.isInteger(value.independentSourceCount) ? { independentSourceCount: value.independentSourceCount } : {}),
        ...(value.members.length ? { sourceEngines: [...new Set(value.members.map((member) => member.engineId))].slice(0, 8) } : {}),
      };
    };
    const trendlines = (trendlineAnalysis.output?.mostRelevantLines ?? []).slice(0, 8).flatMap((line) => {
      const index = Math.max(0, trendlineAnalysis.output!.diagnostics.candleCount - 1);
      const price = line.geometry.scaleMode === "LINEAR"
        ? line.geometry.slope * index + line.geometry.intercept
        : Math.exp(line.geometry.slope * index + line.geometry.intercept);
      return Number.isFinite(price) && price > 0 ? [{
        id: line.id,
        side: line.geometry.side,
        price,
        ...(Number.isFinite(line.score?.totalScore) ? { score: line.score!.totalScore } : {}),
        touches: line.features.hits,
        distanceAtr: line.features.currentDistanceAtr,
        tradeEligible: line.features.tradeEligible,
      }] : [];
    });
    const fibReactionByRatio = new Map(evaluatedAutoFib.reactions.map((reaction) => [reaction.ratio, reaction] as const));
    const engine = {
      ...(fourTabSnapshot ? {
        direction: fourTabSnapshot.directionStructure.direction,
        scenarioState: fourTabSnapshot.decisionScenario.state,
        scenarioDirection: fourTabSnapshot.decisionScenario.direction,
        confidence: fourTabSnapshot.decisionScenario.confidence,
        snapshots: Object.entries(fourTabSnapshot.engineSnapshotIds).map(([engineId, snapshotId]) => ({ engineId, snapshotId })).slice(0, 16),
        structure: {
          ...(zone(fourTabSnapshot.directionStructure.protectedLevel) ? { protectedLevel: zone(fourTabSnapshot.directionStructure.protectedLevel)! } : {}),
          ...(zone(fourTabSnapshot.directionStructure.invalidation) ? { invalidation: zone(fourTabSnapshot.directionStructure.invalidation)! } : {}),
          ...(fourTabSnapshot.directionStructure.latestEvent ? { latestEvent: fourTabSnapshot.directionStructure.latestEvent } : {}),
          ...(fourTabSnapshot.directionStructure.latestEventState ? { latestEventState: fourTabSnapshot.directionStructure.latestEventState } : {}),
        },
        priceMap: {
          ...(cluster(fourTabSnapshot.priceMap.checkpoint) ? { checkpoint: cluster(fourTabSnapshot.priceMap.checkpoint)! } : {}),
          ...(cluster(fourTabSnapshot.priceMap.targetX) ? { targetX: cluster(fourTabSnapshot.priceMap.targetX)! } : {}),
          ...(cluster(fourTabSnapshot.priceMap.targetY) ? { targetY: cluster(fourTabSnapshot.priceMap.targetY)! } : {}),
          ...(cluster(fourTabSnapshot.priceMap.targetZ) ? { targetZ: cluster(fourTabSnapshot.priceMap.targetZ)! } : {}),
          ...(cluster(fourTabSnapshot.priceMap.invalidation) ? { invalidation: cluster(fourTabSnapshot.priceMap.invalidation)! } : {}),
          ...(fourTabSnapshot.priceMap.obstacleCount !== undefined ? { obstacleCount: fourTabSnapshot.priceMap.obstacleCount } : {}),
        },
        volume: {
          state: fourTabSnapshot.participationLiquidity.label,
          partial: fourTabSnapshot.participationLiquidity.partial,
          ...(zone(fourTabSnapshot.participationLiquidity.poc) ? { poc: zone(fourTabSnapshot.participationLiquidity.poc)! } : {}),
          ...(fourTabSnapshot.participationLiquidity.liquidityZones?.length ? { liquidityZones: fourTabSnapshot.participationLiquidity.liquidityZones.map((item) => zone(item)).filter((item): item is { low: number; high: number } => Boolean(item)).slice(0, 6) } : {}),
          ...(fourTabSnapshot.participationLiquidity.sweepCount !== undefined ? { sweepCount: fourTabSnapshot.participationLiquidity.sweepCount } : {}),
          ...(fourTabSnapshot.participationLiquidity.breakoutQuality ? { breakoutQuality: fourTabSnapshot.participationLiquidity.breakoutQuality } : {}),
        },
      } : {}),
      ...(currentPivotRecord ? { pivot: {
        p: currentPivotRecord.p, r1: currentPivotRecord.r1, r2: currentPivotRecord.r2, r3: currentPivotRecord.r3,
        s1: currentPivotRecord.s1, s2: currentPivotRecord.s2, s3: currentPivotRecord.s3,
        referenceMode: currentPivotRecord.referenceMode.toUpperCase().replace(/-/gu, "_"),
        nonCanonical: currentPivotRecord.nonCanonical,
      } } : {}),
      ...(trendlines.length ? { trendlines } : {}),
      ...(trendlineAnalysis.output?.engineVersion ? { trendlineEngineVersion: trendlineAnalysis.output.engineVersion } : {}),
      ...(activeAutoFibSnapshot ? { fibonacci: {
        direction: activeAutoFibSnapshot.direction.toUpperCase(),
        orientation: activeAutoFibSnapshot.orientation.toUpperCase().replace(/-/gu, "_"),
        start: { price: activeAutoFibSnapshot.start.price, time: activeAutoFibSnapshot.start.time },
        end: { price: activeAutoFibSnapshot.end.price, time: activeAutoFibSnapshot.end.time },
        levels: activeAutoFibSnapshot.levels.slice(0, 16).map((level) => {
          const confluence = fibConfluence?.resultByRatio[String(level.ratio)];
          const reaction = fibReactionByRatio.get(level.ratio);
          return {
            ratio: level.ratio,
            price: level.displayPrice,
            role: level.role.toUpperCase().replace(/-/gu, "_"),
            ...(confluence ? { confluenceScore: confluence.score, qualified: confluence.qualified, sourceFamilies: [...new Set(confluence.evidence.map((item) => item.source.toUpperCase().replace(/-/gu, "_")))].slice(0, 8) } : {}),
            ...(reaction ? {
              touchEpisodes: reaction.touchEpisodes,
              wickRejections: reaction.wickRejections,
              rejectionRate: reaction.rejectionRate,
              ...(reaction.lastTouchedAt === undefined ? {} : { lastTouchedAt: reaction.lastTouchedAt }),
              ...(reaction.lastRejectedAt === undefined ? {} : { lastRejectedAt: reaction.lastRejectedAt }),
            } : {}),
          };
        }),
      } } : {}),
      ...(ichimokuSnapshot ? { ichimokuEngine: {
        bias: ichimokuSnapshot.bias,
        regime: ichimokuSnapshot.regime,
        confidenceScore: ichimokuSnapshot.confidenceScore,
        reactions: ichimokuSnapshot.reactions.filter((item) => item.confirmed).slice(-8).map((item) => ({ component: item.component, event: item.event, direction: item.direction, price: item.price, strength: item.strength, confirmed: item.confirmed })),
        targets: ichimokuSnapshot.targets.slice(0, 8).map((item) => ({ rank: item.rank, direction: item.direction, low: item.priceMin, high: item.priceMax, attractionScore: item.attractionScore, resistanceScore: item.resistanceScore })),
        invalidations: ichimokuSnapshot.invalidations.slice(0, 6).map((item) => ({ type: item.type, direction: item.direction, price: item.price })),
      } } : {}),
    };
    return filterSidekickWorkspaceByAnalysisSources({
      version: 1,
      // Keep conversation continuity while live ticks update. A new closed bar
      // creates a fresh context, which is when old price analysis must reset.
      contextId: `${selectedContract.displaySymbol}:${timeframe}:${latestClosed.closeTime}`,
      market: {
        symbol: selectedContract.displaySymbol,
        timeframe,
        currentPrice: selectedPair.currentPrice,
        asOfCloseTime: latestClosed.closeTime,
        updatedAt: lastUpdated,
        pricePrecision: selectedContract.pricePrecision,
      },
      ...(ticker ? {
        ticker: {
          priceChangePercent: ticker.priceChangePercent,
          highPrice: ticker.highPrice,
          lowPrice: ticker.lowPrice,
          quoteVolume: ticker.quoteVolume,
        },
      } : {}),
      ...(premiumIndex || openInterest || longShortRatio ? {
        derivatives: {
          ...(premiumIndex ? {
            markPrice: premiumIndex.markPrice,
            indexPrice: premiumIndex.indexPrice,
            fundingRate: premiumIndex.lastFundingRate,
            nextFundingTime: premiumIndex.nextFundingTime,
          } : {}),
          ...(openInterest ? { openInterest: openInterest.openInterest } : {}),
          ...(longShortRatio ? { longShortRatio: longShortRatio.longShortRatio } : {}),
        },
      } : {}),
      indicators: {
        ...(rsi === null ? {} : { rsi14: rsi }),
        ...(macd === null ? {} : { macd }),
        ...(ichimoku && ichimokuSnapshot ? {
          ichimoku: {
            tenkan: ichimoku.tenkanRaw.at(-1),
            kijun: ichimoku.kijunRaw.at(-1),
            cloudUpper: ichimoku.currentCloudUpper.at(-1),
            cloudLower: ichimoku.currentCloudLower.at(-1),
            ...(futureSpanA !== undefined && futureSpanB !== undefined ? {
              futureCloudUpper: Math.max(futureSpanA, futureSpanB),
              futureCloudLower: Math.min(futureSpanA, futureSpanB),
            } : {}),
            pricePosition: ichimokuSnapshot.features.pricePosition,
            tenkanVsKijun: ichimokuSnapshot.features.tenkanVsKijun,
            currentCloudPolarity: ichimokuSnapshot.features.currentCloudPolarity,
            futureCloudPolarity: ichimokuSnapshot.features.futureCloudPolarity,
            chikouClearanceScore: ichimokuSnapshot.features.chikouClearanceScore,
          },
        } : {}),
      },
      candles: {
        primary: series(timeframe, klines, 120),
        ...(mtfMarket.lower.length && mtfTimeframes.lower !== timeframe ? { lower: series(mtfTimeframes.lower, mtfMarket.lower, 60) } : {}),
        ...(mtfMarket.higher.length && mtfTimeframes.higher !== timeframe ? { higher: series(mtfTimeframes.higher, mtfMarket.higher, 60) } : {}),
      },
      ...(Object.keys(engine).length ? { engine } : {}),
      scanner: {
        running: scannerRunning,
        updatedAt: lastUpdated,
        results: scannerResults.slice(0, 100).map((result) => ({
          symbol: result.symbol,
          timeframe: result.timeframe,
          score: result.score,
          type: result.type,
          price: result.price,
          distancePercent: result.distancePercent,
          touches: result.touches,
          confirmedReactions: result.confirmedReactions,
        })),
      },
    }, analysisSources);
  }, [activeAutoFibSnapshot, activeDestination, analysisSources, currentPivotRecord, evaluatedAutoFib.reactions, fibConfluence, fourTabSnapshot, ichimokuSnapshot, klines, lastUpdated, longShortRatio, macd, mtfMarket.higher, mtfMarket.lower, mtfTimeframes.higher, mtfTimeframes.lower, openInterest, premiumIndex, rsi, scannerResults, scannerRunning, selectedContract.displaySymbol, selectedContract.pricePrecision, selectedPair.currentPrice, ticker, timeframe, trendlineAnalysis.output]);
  const averageVolume = useMemo(() => {
    return calculateAverageVolume(klines);
  }, [klines]);
  const hasSelectedMarket = marketPair?.apiSymbol === selectedContract.apiSymbol && klines.length > 0;
  const selectScannerResult = (result: ScannerTabResult) => {
    const contract = contracts.find((item) => item.displaySymbol === result.symbol);
    if (contract) setSelectedContract(contract);
    const nextTimeframe = timeframes.find((item) => item === result.timeframe);
    if (nextTimeframe) setTimeframe(nextTimeframe);
    setActiveTab("market");
    setActiveDestination("chart");
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  };

  const renderAlertBanner = () => alerts[0] ? (
    <div role="status" aria-live="polite" className="ui-alert-enter border-b border-[#2b3139] bg-[#3d3215] px-4 py-2 text-xs leading-5 text-[#fcd535]">
      {alerts[0].message}
    </div>
  ) : null;

  const renderAnalysisPanel = () => (
    <FourTabAnalysisPanel
      activeTab={analysisTab}
      onTabChange={(tab) => {
        setAnalysisTab(tab);
        setActiveDestination("plan");
      }}
      snapshot={fourTabSnapshot}
      error={fourTabAnalysisError}
      timeframe={timeframe}
      currentPrice={selectedPair.currentPrice}
      pricePrecision={selectedContract.pricePrecision}
      history={tradePlanHistory.events}
      historyStorage={tradePlanHistory.storage}
      onOpenChart={(tab) => {
        setAnalysisTab(tab);
        navigateToDestination("chart");
      }}
      onCreateAlert={async (definition, name) => {
        // Alert persistence is an explicit user action. Keep Supabase/auth
        // code out of the initial dashboard bundle until it is needed.
        const { createPersistentAlert } = await import("@/backend/alertsRepository");
        await createPersistentAlert(definition, name);
      }}
      onOpenFutures={(prefill) => {
        setDemoPlanPrefill(prefill);
        navigateToDestination("futures");
      }}
    />
  );

  const renderSidekickPanel = () => (
    <Suspense fallback={<ToolPanelFallback />}>
      <SidekickPanel
        snapshot={fourTabAnalysisError ? null : fourTabSnapshot}
        currentPrice={selectedPair.currentPrice}
        workspaceContext={sidekickWorkspaceContext}
        reactionLevels={filteredSidekickReactionLevels}
        pricePrecision={selectedContract.pricePrecision}
        presentationMode={presentationSettings.mode === "TEXT_ONLY" ? "TEXT_ONLY" : "HIGHLIGHT"}
        onChartOperations={setSidekickOperations}
        onOpenScanner={(requestedTimeframe) => {
          const nextTimeframe = timeframes.find((item) => item === requestedTimeframe);
          setActiveTab("scanner");
          setActiveDestination("scanner");
          void scanMarket(nextTimeframe);
        }}
        providerKey={sidekickProviderKey}
        onProviderKeyChange={setSidekickProviderKey}
        model={sidekickModel}
        onModelChange={setSidekickModel}
        showConnectionControl={false}
      />
    </Suspense>
  );

  const navigateToDestination = (destination: AppDestination) => {
    setActiveDestination(destination);
    setShowPairSelector(false);
    if (destination === "futures") setActiveTab("futures");
    if (destination === "market") setActiveTab("market");
    if (destination === "news") setActiveTab("news");
    if (destination === "scanner") setActiveTab("scanner");
    if (destination === "settings") setActiveTab("settings");

    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  };
  const workspaceDescription = activeTab === "market"
    ? "Đọc nhanh sức mua bán, động lượng và dòng tiền."
    : activeTab === "scanner"
      ? "Tìm thị trường đang có vùng phản ứng đáng chú ý."
      : activeTab === "news"
        ? "Theo dõi tin tức tiền mã hóa và lọc theo tài sản đang xem."
      : activeTab === "futures"
        ? "Thực hành giao dịch Futures bằng số dư demo, không đặt lệnh thật."
        : "Quản lý hiển thị, nguồn phân tích và cấu hình engine.";

  return (
    <main className="ui-app-shell min-h-screen overflow-x-hidden bg-[#0b0e11] pb-[calc(4.25rem+env(safe-area-inset-bottom)+1rem)] text-[#eaecef] md:pb-0" onClick={() => showPairSelector && setShowPairSelector(false)}>
      <div className="mx-auto w-full max-w-[1600px]">
        <section className="overflow-hidden border-x border-[#2b3139] bg-[#0b0e11]">
          <TradingHeader contracts={contracts} selectedContract={selectedContract} selectedPair={selectedPair} onSelectContract={setSelectedContract} showPairSelector={showPairSelector} onTogglePairSelector={() => setShowPairSelector((isOpen) => !isOpen)} contractsLoading={contractsLoading} contractsError={contractsError} onRetryContracts={retryContracts} marketLoading={marketLoading} marketError={marketError ?? marketWarning} socketConnected={socketConnected} lastUpdated={lastUpdated} onOpenChart={() => navigateToDestination("chart")} />
          {marketWarning && <p role="status" className="ui-alert-enter border-b border-[#2b3139] bg-[#3d3215] px-4 py-1.5 text-[10px] text-[#fcd535]">{marketWarning}</p>}
          <AppBottomNavigation activeDestination={activeDestination} onNavigate={navigateToDestination} />
          {activeDestination === "chart" && (
          <div className="ui-app-screen-enter grid min-h-[calc(100dvh-13rem)] xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className="min-w-0 border-[#2b3139] xl:border-r">
              {renderAlertBanner()}
              <TimeframeSelector
                selected={timeframe}
                onSelect={setTimeframe}
                metrics={timeframeReactionLevels}
                loading={timeframeReactionLoading}
                failedTimeframes={timeframeReactionFailed}
                pricePrecision={selectedContract.pricePrecision}
              />
              <div className="ui-chart-toolbar flex min-h-11 items-center justify-between gap-3 border-b border-[#2b3139] bg-[#0b0e11] px-3 py-1 sm:px-4">
                <p className="text-xs text-[#b7bdc6]">Biểu đồ giá <span className="ml-2 text-[#848e9c]">Binance Futures</span></p>
                <div className="flex h-full items-center gap-2">
                  <span className="rounded-[3px] bg-[#181a20] px-2 py-1 text-[9px] font-medium text-[#b7bdc6]" aria-label={`Chế độ biểu đồ: ${chartMode === "simple" ? "Gọn" : "Đầy đủ"}`}>
                    {chartMode === "simple" ? "Gọn" : "Đầy đủ"}
                  </span>
                  <button type="button" onClick={() => navigateToDestination("settings")} className="ui-pressable inline-flex min-h-11 items-center gap-1.5 rounded-[3px] border border-[#2b3139] px-3 text-xs font-medium text-[#b7bdc6] hover:border-[#474d57] hover:text-[#eaecef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535]">
                    <Settings2 className="h-3 w-3" aria-hidden="true" />
                    Cài đặt
                  </button>
                </div>
              </div>
              <section id="market-chart" aria-labelledby="price-chart-title" aria-busy={marketLoading} className="ui-chart-frame ui-motion-surface relative bg-[#0b0e11]">
                <h1 id="price-chart-title" className="sr-only">Biểu đồ {selectedContract.displaySymbol} · Khung {timeframe}</h1>
                {hasSelectedMarket ? (
                  <CandlestickChart
                    candles={klines}
                    pair={selectedPair}
                    timeframe={timeframe}
                    loading={marketLoading}
                    pivotRecords={chartMode === "simple" ? [] : dailyPivotRecords}
                    pivotSettings={pivotSettings}
                    getDailyPeriodId={getBinanceDailyPeriodId}
                    autoFibSnapshot={chartMode === "simple" ? null : activeAutoFibSnapshot}
                    autoFibVisibleRatios={fibVisibleRatios}
                    ichimokuSnapshot={chartMode === "simple" ? null : ichimokuSnapshot}
                    trendlineSettings={chartTrendlineSettings}
                    trendlineOutput={trendlineAnalysis.output}
                    analysisSnapshot={fourTabAnalysisError ? null : fourTabSnapshot}
                    analysisTab={analysisTab}
                    presentationSettings={chartPresentationSettings}
                    sidekickOperations={sidekickOperations}
                  />
                ) : <div className="ui-panel-enter flex min-h-[520px] items-center justify-center px-6 text-center"><div role={marketError ? "alert" : "status"}><span aria-hidden="true" className={`mx-auto mb-3 block h-1 w-24 rounded-full ${marketError ? "bg-[#f6465d]" : "ui-shimmer bg-[#2b3139]"}`} /><p className="text-sm font-medium text-[#eaecef]">{marketError ? `Chưa tải được ${selectedContract.displaySymbol}` : `Đang tải ${selectedContract.displaySymbol}…`}</p><p className="mt-1 text-xs text-[#848e9c]">{marketError ?? "Đang lấy dữ liệu giá từ Binance Futures."}</p>{marketError && <button type="button" onClick={retryMarket} className="ui-pressable mt-4 h-9 bg-[#fcd535] px-4 text-xs font-medium text-[#181a20]">Thử tải lại</button>}</div></div>}
                {marketLoading && hasSelectedMarket && <div role="status" className="ui-pop-in pointer-events-none absolute left-3 top-3 z-10 bg-[#1e2329]/90 px-2 py-1 text-[10px] text-[#848e9c]">Đang cập nhật...</div>}
              </section>
            </div>
            <aside aria-label="Góc nhìn nhanh" className="hidden min-w-0 bg-[#181a20] xl:block">
              {renderAnalysisPanel()}
            </aside>
          </div>
          )}
        </section>

        {activeDestination === "plan" && (
          <section aria-label="Kế hoạch giao dịch" className="ui-app-screen-enter mx-auto max-w-3xl border-x border-b border-[#2b3139] bg-[#181a20]">
            {renderAlertBanner()}
            <div className="flex items-center justify-between border-b border-[#2b3139] bg-[#111318] px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-[#eaecef]">Kế hoạch giao dịch</h2>
                <p className="mt-1 text-[10px] text-[#5e6673]">{selectedContract.displaySymbol} · {timeframe} · đọc từng góc nhìn trong một màn hình riêng.</p>
              </div>
              <button type="button" onClick={() => navigateToDestination("chart")} className="ui-pressable rounded-[3px] border border-[#2b3139] px-3 py-2 text-[10px] font-medium text-[#b7bdc6] hover:text-[#eaecef]">Xem chart</button>
            </div>
            {renderAnalysisPanel()}
          </section>
        )}

        {activeDestination === "sidekick" && (
          <section aria-label="AI Sidekick" className="ui-app-screen-enter mx-auto max-w-4xl border-x border-b border-[#2b3139] bg-[#181a20]">
            {fourTabAnalysisError && <div className="border-b border-[#2b3139] px-4 py-2"><AnalysisStatusBadge snapshot={fourTabSnapshot} error={fourTabAnalysisError} /></div>}
            {renderSidekickPanel()}
          </section>
        )}

        {(activeDestination === "futures" || activeDestination === "market" || activeDestination === "news" || activeDestination === "scanner" || activeDestination === "settings") && (
        <section id="extra-tools" className="ui-workspace-surface ui-app-screen-enter ui-motion-surface mx-auto max-w-6xl overflow-hidden border-x border-b border-[#2b3139] bg-[#181a20]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b3139] bg-[#111318] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-[#eaecef]">{activeDestination === "futures" ? "Futures Demo" : activeDestination === "market" ? "Thị trường" : activeDestination === "news" ? "Tin tức thị trường" : activeDestination === "scanner" ? "Bộ quét" : "Cài đặt"}</h2>
              <p className="mt-1 text-[10px] text-[#5e6673]">{workspaceDescription}</p>
            </div>
            <span className="rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 py-1 text-[9px] text-[#848e9c]">{selectedContract.displaySymbol} · {timeframe}</span>
          </div>
          <div id="signal-panel" role="region" aria-label={activeTab === "market" ? "Thị trường" : activeTab === "news" ? "Tin tức thị trường" : activeTab === "scanner" ? "Bộ quét" : activeTab === "futures" ? "Futures Demo" : "Cài đặt"} className="pb-8">
            <Suspense fallback={<ToolPanelFallback />}>
              <DashboardToolContent
              activeTab={activeTab}
              market={{
                pair: selectedPair,
                rsi,
                macd,
                recentVolume,
                averageVolume,
                premium: premiumIndex,
                ratio: longShortRatio,
                openInterest,
                ticker,
                classifyRsi,
                ichimokuSnapshot,
              }}
              scanner={{
                results: scannerResults,
                progress: scannerProgress,
                running: scannerRunning,
                error: scannerError,
                notice: scannerNotice,
                onScan: () => { setActiveTab("scanner"); void scanMarket(); },
                onCancel: cancelMarketScan,
                onSelect: selectScannerResult,
              }}
              news={{
                articles: marketNews.articles,
                loading: marketNews.loading,
                error: marketNews.error,
                selectedSymbol: selectedContract.displaySymbol,
                symbolCounts: marketNews.symbolCounts,
                unreadCount: marketNews.unreadCount,
                isRead: marketNews.isRead,
                onRead: marketNews.markRead,
                onReadAll: marketNews.markAllRead,
                onRefresh: () => { void marketNews.refresh(); },
              }}
               futures={{
                 apiSymbol: selectedContract.apiSymbol,
                 displaySymbol: selectedContract.displaySymbol,
                 baseAsset: selectedContract.baseAsset,
                 quoteAsset: selectedContract.quoteAsset,
                 markPrice: selectedPair.currentPrice,
                 pricePrecision: selectedContract.pricePrecision,
                 planPrefill: demoPlanPrefill,
               }}
              settings={{
                chartMode,
                onChartModeChange: setChartMode,
                presentationSettings,
                onPresentationSettingsChange: setPresentationSettings,
                analysisSources,
                onAnalysisSourcesChange: setAnalysisSources,
                autoFibSnapshot: activeAutoFibSnapshot,
                fibEvaluation: fibConfluence,
                fibDisplayMode,
                onFibDisplayModeChange: setFibDisplayMode,
                trendlineSettings,
                onTrendlineSettingsChange: setTrendlineSettings,
                onResetTrendlineSettings: () => setTrendlineSettings(DEFAULT_TRENDLINE_UI_SETTINGS),
                pivotSettings,
                onPivotSettingsChange: setPivotSettings,
                currentPivotRecord,
                analysisSnapshot: fourTabAnalysisError ? null : fourTabSnapshot,
                contract: selectedContract,
                symbol: selectedContract.displaySymbol,
                timeframe,
                sidekickProviderKey,
                onSidekickProviderKeyChange: setSidekickProviderKey,
                sidekickModel,
                onSidekickModelChange: setSidekickModel,
              }}
              />
            </Suspense>
          </div>
        </section>
        )}
      </div>

    </main>
  );
}
