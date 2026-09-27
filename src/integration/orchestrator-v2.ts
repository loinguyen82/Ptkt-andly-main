import { confirmedCandles, type AnalysisContext, type EngineSnapshot } from "@/core/types";
import { fingerprint } from "@/core/fingerprint";
import { analyzeStructure, analyzeHorizontalZones, analyzeVolatilityRegime, previousCalendarHighLow } from "@/engines/structure-hierarchy";
import { analyzeSupportResistanceHeatmap } from "@/engines/support-resistance-heatmap";
import { analyzeChartPatterns } from "@/engines/chart-patterns";
import { calculateAnchoredVwap } from "@/engines/anchored-vwap";
import { calculateAnchoredVolumeProfile } from "@/engines/anchored-volume-profile";
import { detectLiquidityPools, detectSweeps } from "@/engines/liquidity-pools";
import { assessBreakoutQuality } from "@/engines/breakout-quality";
import { assessParticipation, calculateVolumeProfile, calculateVwap } from "@/engines/volume";
import { analyzeDerivativesContext, type DerivativesContextInput } from "@/engines/derivatives-context";
import { buildEvidenceGroups } from "./evidence-graph";
import { adaptFib, adaptIchimoku, adaptPivot, adaptTrendline, ichimokuSnapshotIdentity } from "./existing-engine-adapters";
import { adaptAnchoredVolumeProfile, adaptAnchoredVwap, adaptSupportResistanceHeatmap } from "./heatmap-avwap-adapters";
import { adaptChartPatterns } from "./chart-pattern-adapter";
import { buildTargetRoute, type TargetRoute } from "./target-graph-v2";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS, type AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import { sourceEnabled } from "@/contracts/analysis-source-settings";
import type { AutoFibSnapshot } from "@/auto-fib";
import type { DailyPivotRecord } from "@/pivot-engine";
import type { EngineOutput } from "@/spidertrend-auto-trendline";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku";
import { ScenarioEngineV2 } from "./scenario-engine-v2";
import { clusterLevels, isActionableRoute, snapshotIdFromEngines, validateFourTabSnapshot, type AnalysisEvidence, type FourTabAnalysisSnapshot, type RawPriceLevel, type ScenarioBranch } from "./four-tab-snapshot-v2";
import { evaluateSelectiveTradePolicy, type SelectiveTradePolicyConfig, type SelectiveTradePolicyInput } from "./selective-trade-policy";

interface ActiveRoute {
  direction: "BULLISH" | "BEARISH";
  route: TargetRoute;
  lifecycleId: string;
  sourcePolicyId: string;
  trendlineVersion: string;
  terminalAt?: number;
}

export class FourTabAnalysisOrchestrator {
  private readonly scenarioEngine: ScenarioEngineV2;
  private readonly activeRoutes = new Map<string, ActiveRoute>();

  constructor(private readonly maxTrackedMarkets = 256) {
    if (!Number.isInteger(maxTrackedMarkets) || maxTrackedMarkets < 1) throw new Error("Invalid orchestrator retention limit");
    this.scenarioEngine = new ScenarioEngineV2(maxTrackedMarkets * 2);
  }

  private storeActiveRoute(key: string, value: ActiveRoute): void {
    this.activeRoutes.delete(key);
    this.activeRoutes.set(key, value);
    while (this.activeRoutes.size > this.maxTrackedMarkets) {
      const oldest = this.activeRoutes.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.activeRoutes.delete(oldest);
    }
  }

  analyze(context: AnalysisContext, protectedSources: { fib?: AutoFibSnapshot | null; pivot?: DailyPivotRecord | null; trendline?: EngineOutput | null; ichimoku?: IchimokuAnalysisSnapshot | null; lowerCandles?: readonly import("@/core/types").Candle[]; derivatives?: DerivativesContextInput } = {}, sourceSettings?: AnalysisSourceSettings, dataCoverage?: import("./four-tab-snapshot-v2").DataCoverage, selective?: { config: SelectiveTradePolicyConfig; input?: Pick<SelectiveTradePolicyInput, "derivatives" | "calibration"> }): FourTabAnalysisSnapshot {
    const effectiveSourceSettings = sourceSettings ?? DEFAULT_ANALYSIS_SOURCE_SETTINGS;
    const sourcePolicyId = fingerprint(effectiveSourceSettings);
    const volumeEnabled = sourceEnabled(effectiveSourceSettings, "VOLUME_PROFILE");
    const closedCandles = confirmedCandles(context.candles, context.asOfCloseTime);
    const latestClosedCandle = closedCandles.at(-1);
    const price = latestClosedCandle?.close ?? 0;
    const anchoredVolumeAnchor = { type: "HIGHEST_VOLUME" as const, lookback: 96 };
    const structure = analyzeStructure(context); const zones = analyzeHorizontalZones(context, structure.payload ?? { direction: "TRANSITION", pivots: [], events: [] }); const heatmap = analyzeSupportResistanceHeatmap(context); const chartPatterns = analyzeChartPatterns(context); const regime = analyzeVolatilityRegime(context); const vwap = calculateVwap(context); const anchoredVwap = volumeEnabled ? calculateAnchoredVwap(context, { anchor: anchoredVolumeAnchor, bandMultipliers: [1, 2] }) : null; const profile = calculateVolumeProfile(context, { lowerCandles: protectedSources.lowerCandles }); const anchoredVolumeProfile = volumeEnabled ? calculateAnchoredVolumeProfile(context, { anchor: anchoredVolumeAnchor, lowerCandles: protectedSources.lowerCandles }) : null; const participation = assessParticipation(context); const pools = detectLiquidityPools(context, zones.payload ?? []);
    const breakoutZone = [...(zones.payload ?? [])].sort((left, right) => { const distance = (zone: { low: number; high: number }) => price < zone.low ? zone.low - price : price > zone.high ? price - zone.high : 0; return distance(left.zone) - distance(right.zone) || left.id.localeCompare(right.id); })[0];
    const breakoutVolumeHistory = closedCandles.slice(-21, -1);
    const breakoutAverageVolume = breakoutVolumeHistory.length > 0 ? breakoutVolumeHistory.reduce((sum, candle) => sum + candle.volume, 0) / breakoutVolumeHistory.length : undefined;
    const sweeps = detectSweeps(context, pools.payload ?? []); const breakout = breakoutZone ? assessBreakoutQuality(context, breakoutZone.zone, regime.payload?.atr ?? 0, breakoutAverageVolume) : null;
    const derivatives = protectedSources.derivatives ? analyzeDerivativesContext(context, protectedSources.derivatives) : null;
    const previousDay = previousCalendarHighLow(context, "DAY"); const previousWeek = previousCalendarHighLow(context, "WEEK"); const previousMonth = previousCalendarHighLow(context, "MONTH");
    const engineEntries: readonly (readonly [string, EngineSnapshot<unknown>])[] = [["STRUCTURE_HIERARCHY", structure], ["HORIZONTAL_ZONES", zones], ["SUPPORT_RESISTANCE_HEATMAP", heatmap], ["CHART_PATTERNS", chartPatterns], ["VOLATILITY_REGIME", regime], ["VWAP", vwap], ...(anchoredVwap ? [["ANCHORED_VWAP", anchoredVwap] as const] : []), ["VOLUME_PROFILE", profile], ...(anchoredVolumeProfile ? [["ANCHORED_VOLUME_PROFILE", anchoredVolumeProfile] as const] : []), ["PARTICIPATION", participation], ["LIQUIDITY_POOLS", pools], ["LIQUIDITY_SWEEPS", sweeps], ["PREVIOUS_DAY", previousDay], ["PREVIOUS_WEEK", previousWeek], ["PREVIOUS_MONTH", previousMonth], ...(breakout ? [["BREAKOUT_QUALITY", breakout] as const] : []), ...(derivatives ? [["DERIVATIVES_CONTEXT", derivatives] as const] : [])];
    const engines = engineEntries.map((entry) => entry[1]);
    const protectedResults = [
      !sourceEnabled(effectiveSourceSettings, "AUTO_FIB") ? adaptFib(null) : adaptFib(protectedSources.fib),
      !sourceEnabled(effectiveSourceSettings, "PIVOT") ? adaptPivot(null) : adaptPivot(protectedSources.pivot, protectedSources.pivot ? `pivot:${fingerprint(protectedSources.pivot)}` : undefined),
      !sourceEnabled(effectiveSourceSettings, "AUTO_TRENDLINE") ? adaptTrendline(null) : adaptTrendline(protectedSources.trendline),
      !sourceEnabled(effectiveSourceSettings, "ICHIMOKU") ? adaptIchimoku(null) : adaptIchimoku(protectedSources.ichimoku),
    ];
    const heatmapResult = adaptSupportResistanceHeatmap(heatmap);
    const chartPatternResult = adaptChartPatterns(chartPatterns);
    const anchoredVwapResult = adaptAnchoredVwap(anchoredVwap);
    const anchoredVolumeProfileResult = adaptAnchoredVolumeProfile(anchoredVolumeProfile);
    const protectedSnapshotIds = Object.fromEntries([
      sourceEnabled(effectiveSourceSettings, "AUTO_FIB") && protectedSources.fib ? ["AUTO_FIB", protectedSources.fib.snapshotId] : null,
      sourceEnabled(effectiveSourceSettings, "PIVOT") && protectedSources.pivot ? ["PIVOT", `pivot:${fingerprint(protectedSources.pivot)}`] : null,
      sourceEnabled(effectiveSourceSettings, "AUTO_TRENDLINE") && protectedSources.trendline ? ["AUTO_TRENDLINE", protectedSources.trendline.snapshotId] : null,
      sourceEnabled(effectiveSourceSettings, "ICHIMOKU") && protectedSources.ichimoku ? ["ICHIMOKU", ichimokuSnapshotIdentity(protectedSources.ichimoku)] : null,
    ].filter((entry): entry is [string, string] => entry !== null));
    const engineSnapshotIds: Readonly<Record<string, string>> = {
      ...Object.fromEntries(engineEntries.map(([engineId, engine]) => [engineId, engine.snapshotId])),
      ...protectedSnapshotIds,
    };
    const protectedLevels = protectedResults.flatMap((result) => result.levels);
    const protectedObjects = protectedResults.flatMap((result) => result.objects);
    const protectedEvidence = protectedResults.flatMap((result) => result.evidence);
    const nativeLevels = [...heatmapResult.levels, ...anchoredVwapResult.levels, ...anchoredVolumeProfileResult.levels];
    const nativeObjects = [...heatmapResult.objects, ...chartPatternResult.objects, ...anchoredVwapResult.objects, ...anchoredVolumeProfileResult.objects];
    const derivativesEvidence: AnalysisEvidence[] = [];
    const derivativesPayload = derivatives?.payload;
    if (derivatives && derivativesPayload && derivativesPayload.alignment !== "UNAVAILABLE" && derivativesPayload.alignment !== "NEUTRAL") {
      derivativesEvidence.push({
        id: "derivatives:positioning",
        engineId: derivatives.engineId,
        engineSnapshotId: derivatives.snapshotId,
        family: "DERIVATIVES_POSITIONING",
        direction: derivativesPayload.alignment,
        strength: Math.min(1, Math.max(0.35, derivativesPayload.coverage.available / Math.max(1, derivativesPayload.coverage.expected))),
        independenceKey: "derivatives-positioning",
        plainReason: derivativesPayload.state,
      });
    }
    if (derivatives && derivativesPayload?.takerImbalance !== null && derivativesPayload?.takerImbalance !== undefined) {
      const magnitude = Math.min(1, Math.abs(derivativesPayload.takerImbalance));
      if (magnitude > 0) {
        derivativesEvidence.push({
          id: "derivatives:taker-flow",
          engineId: derivatives.engineId,
          engineSnapshotId: derivatives.snapshotId,
          family: "ORDER_FLOW",
          direction: derivativesPayload.takerImbalance > 0 ? "BULLISH" : "BEARISH",
          strength: Math.max(0.35, magnitude),
          independenceKey: "order-flow:taker",
          plainReason: `Taker imbalance ${derivativesPayload.takerImbalance.toFixed(3)}`,
        });
      }
    }
    const nativeEvidence = [...heatmapResult.evidence, ...anchoredVwapResult.evidence, ...anchoredVolumeProfileResult.evidence, ...derivativesEvidence];
    const evidenceGroups = buildEvidenceGroups([...protectedEvidence, ...nativeEvidence]);
    const strengthByLevelId = new Map(evidenceGroups.flatMap((group) => group.members.map((item) => [item.id, group.effectiveStrength] as const)));
    const direction: ScenarioBranch["direction"] = structure.payload?.direction === "BULLISH" ? "BULLISH" : structure.payload?.direction === "BEARISH" ? "BEARISH" : "NEUTRAL";
    const horizontalFallbackLevels: RawPriceLevel[] = heatmapResult.levels.length > 0 ? [] : (zones.payload ?? []).map((zone) => ({ id: zone.id, engineId: zones.engineId, snapshotId: zones.snapshotId, zone: zone.zone, strength: zone.strength, independenceKey: zone.id, label: zone.side }));
    const levels: RawPriceLevel[] = [...protectedLevels, ...nativeLevels, ...horizontalFallbackLevels].map((level) => ({ ...level, strength: strengthByLevelId.get(level.id) ?? level.strength }));
    if (volumeEnabled && Number.isFinite(vwap.payload?.current)) levels.push({ id: "vwap:current", engineId: vwap.engineId, snapshotId: vwap.snapshotId, zone: { low: vwap.payload!.current!, high: vwap.payload!.current! }, strength: 0.55, independenceKey: "vwap-current", label: "VWAP" });
    if (volumeEnabled && profile.payload?.poc) levels.push({ id: "profile:poc", engineId: profile.engineId, snapshotId: profile.snapshotId, zone: { low: profile.payload.poc, high: profile.payload.poc }, strength: 0.65, independenceKey: "volume-profile", label: "POC" });
    if (volumeEnabled) for (const node of profile.payload?.nodes ?? []) levels.push({ id: `profile:${node.type}:${node.zone.low}`, engineId: profile.engineId, snapshotId: profile.snapshotId, zone: node.zone, strength: node.strength, independenceKey: `volume-profile-${node.type}`, label: node.type });
    for (const [name, engineId, snapshot] of [["PD", "PREVIOUS_DAY", previousDay], ["PW", "PREVIOUS_WEEK", previousWeek], ["PM", "PREVIOUS_MONTH", previousMonth]] as const) if (snapshot.payload) { levels.push({ id: `${name}:high`, engineId, snapshotId: snapshot.snapshotId, zone: { low: snapshot.payload.high, high: snapshot.payload.high }, strength: 0.6, independenceKey: `${name}:high`, label: `${name}H` }, { id: `${name}:low`, engineId, snapshotId: snapshot.snapshotId, zone: { low: snapshot.payload.low, high: snapshot.payload.low }, strength: 0.6, independenceKey: `${name}:low`, label: `${name}L` }); }
    const clusters = clusterLevels(levels, Math.max(context.tickSize * 5, (regime.payload?.atr ?? 0) * 0.15));
    const coverageBlocked = dataCoverage?.label === "THIẾU DỮ LIỆU";
    const emptyRoute: TargetRoute = { checkpoint: undefined, targetX: undefined, targetY: undefined, targetZ: undefined, invalidation: undefined, obstacles: [] };
    const proposedRoute = direction === "NEUTRAL" ? emptyRoute : buildTargetRoute(clusters, price, direction, Math.max(context.tickSize * 5, (regime.payload?.atr ?? 0) * 0.25));
    // Keep route lifecycle stable across candle/data revisions under the same
    // authoritative source policy, but never let a disabled source or engine
    // version from another thesis keep influencing retained integration state.
    const trendlineVersion = sourceEnabled(effectiveSourceSettings, "AUTO_TRENDLINE")
      ? protectedSources.trendline?.engineVersion ?? "UNKNOWN"
      : "DISABLED";
    const routeKey = `${context.symbol}:${context.timeframe}`;
    let activeRoute = this.activeRoutes.get(routeKey);
    const activeRouteExpired = activeRoute?.terminalAt !== undefined && context.asOfCloseTime > activeRoute.terminalAt;
    const routePolicyChanged = Boolean(activeRoute && (
      activeRoute.sourcePolicyId !== sourcePolicyId
      || activeRoute.trendlineVersion !== trendlineVersion
    ));
    if (direction === "NEUTRAL" || coverageBlocked || Boolean(activeRoute && activeRoute.direction !== direction) || activeRouteExpired || routePolicyChanged) {
      this.activeRoutes.delete(routeKey);
      activeRoute = undefined;
    }
    const route = activeRoute?.route ?? proposedRoute;
    const routeActionable = isActionableRoute(direction, route.checkpoint, route.targetX, route.invalidation);
    if (!activeRoute && !coverageBlocked && direction !== "NEUTRAL" && routeActionable) {
      activeRoute = {
        direction,
        route,
        sourcePolicyId,
        trendlineVersion,
        lifecycleId: `${context.asOfCloseTime}:${sourcePolicyId}:${trendlineVersion}`,
      };
      this.storeActiveRoute(routeKey, activeRoute);
    }
    const checkpoint = route.checkpoint; const targetX = route.targetX; const invalidation = route.invalidation;
    const retainedIds = new Map<string, Set<string>>();
    for (const cluster of [route.checkpoint, route.targetX, route.targetY, route.targetZ, route.invalidation]) {
      for (const member of cluster?.members ?? []) {
        if (engineSnapshotIds[member.engineId] === member.snapshotId) continue;
        const ids = retainedIds.get(member.engineId) ?? new Set<string>();
        ids.add(member.snapshotId);
        retainedIds.set(member.engineId, ids);
      }
    }
    const retainedEngineSnapshotIds: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
      [...retainedIds.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([engineId, ids]) => [engineId, [...ids].sort()] as const),
    );
    const lifecycle = this.scenarioEngine.update({ symbol: context.symbol, timeframe: context.timeframe, direction, asOfCloseTime: context.asOfCloseTime, close: price, latestClosedCandle, trigger: checkpoint, invalidation, targetX, targetY: route.targetY, targetZ: route.targetZ, lifecycleId: activeRoute?.lifecycleId, structureClear: direction !== "NEUTRAL" && !coverageBlocked });
    if (lifecycle.state === "INVALIDATED" && activeRoute) this.storeActiveRoute(routeKey, { ...activeRoute, terminalAt: context.asOfCloseTime });
    const alternativeDirection = direction === "BULLISH" ? "BEARISH" as const : "BULLISH" as const;
    const alternativeRoute = direction === "NEUTRAL" ? undefined : buildTargetRoute(clusters, price, alternativeDirection, Math.max(context.tickSize * 5, (regime.payload?.atr ?? 0) * 0.25));
    const legacyBranches: readonly ScenarioBranch[] = coverageBlocked
      ? [{ type: "NO_TRADE", direction: "NEUTRAL", reason: "Thiếu dữ liệu MTF xác nhận" }]
      : direction === "NEUTRAL" || !routeActionable || lifecycle.state === "NO_TRADE"
        ? [{ type: "NO_TRADE", direction: "NEUTRAL", reason: lifecycle.weakeningReason ?? "Chưa đủ cấu trúc hoặc mức vô hiệu" }]
        : [{ type: "PRIMARY", direction, reason: "Theo cấu trúc chính", checkpoint, targetX, invalidation }, { type: "ALTERNATIVE", direction: alternativeDirection, reason: "Kích hoạt khi thesis chính mất hiệu lực", checkpoint: alternativeRoute?.checkpoint, targetX: alternativeRoute?.targetX, invalidation: alternativeRoute?.invalidation }];
    const selectiveDecision = selective?.config.mode === "SELECTIVE_V3"
      ? evaluateSelectiveTradePolicy({
          direction,
          routeActionable,
          checkpoint,
          targetX,
          invalidation,
          scenarioState: coverageBlocked ? "NO_TRADE" : lifecycle.state,
          mtfContext: dataCoverage?.mtfContext,
          participationState: participation.payload?.state,
          volumeEnabled,
          derivatives: selective.input?.derivatives ?? (derivativesPayload ? {
            coveragePassed: derivativesPayload.coverage.complete,
            alignment: derivativesPayload.alignment === direction ? "ALIGNED" : derivativesPayload.alignment === "UNAVAILABLE" ? "UNAVAILABLE" : derivativesPayload.alignment === "NEUTRAL" ? "MIXED" : "CONFLICT",
          } : undefined),
          calibration: selective.input?.calibration,
        }, selective.config)
      : undefined;
    const selectiveAbstains = selectiveDecision?.status === "ABSTAIN";
    const branches: readonly ScenarioBranch[] = selectiveAbstains
      ? [{ type: "NO_TRADE", direction: "NEUTRAL", reason: selectiveDecision.reasons[0] ?? "Selective V3 abstained" }]
      : legacyBranches;
    const mtfContextIncomplete = dataCoverage?.mtfContext?.lowerTiming === "MISSING" || dataCoverage?.mtfContext?.higherRegime === "MISSING";
    const confidence = coverageBlocked || mtfContextIncomplete || dataCoverage?.mtfContext?.counterTrend || (volumeEnabled && (participation.payload?.state === "WEAK" || participation.payload?.state === "UNAVAILABLE")) ? "Thấp" as const : volumeEnabled && participation.payload?.state === "STRONG" ? "Khá" as const : "Trung bình" as const;
    const integrationInputs = { market: { symbol: context.symbol, timeframe: context.timeframe, asOfCloseTime: context.asOfCloseTime }, protectedSnapshotIds, retainedEngineSnapshotIds, sourceSettings: effectiveSourceSettings, dataCoverage: dataCoverage ?? null, route, lifecycle: { id: activeRoute?.lifecycleId ?? null, state: lifecycle.state, createdAtCloseTime: lifecycle.createdAtCloseTime, confirmedAt: lifecycle.confirmedAt ?? null, retestTouchedAt: lifecycle.retestTouchedAt ?? null, reactionConfirmedAt: lifecycle.reactionConfirmedAt ?? null, reachedTargets: lifecycle.reachedTargets, weakeningReason: lifecycle.weakeningReason ?? null, invalidationReason: lifecycle.invalidationReason ?? null }, ...(selectiveDecision ? { selective: { policy: selective?.config, decision: selectiveDecision } } : {}) };
    const trigger = checkpoint
      ? direction === "BULLISH"
        ? `Đóng nến trên ${checkpoint.zone.high.toFixed(2)}`
        : direction === "BEARISH"
          ? `Đóng nến dưới ${checkpoint.zone.low.toFixed(2)}`
          : undefined
      : undefined;
    const snapshot: FourTabAnalysisSnapshot = { snapshotId: snapshotIdFromEngines(engines, integrationInputs), symbol: context.symbol, primaryTimeframe: context.timeframe, asOfCloseTime: context.asOfCloseTime, dataCoverage, engineSnapshotIds, ...(Object.keys(retainedEngineSnapshotIds).length > 0 ? { retainedEngineSnapshotIds } : {}), chartObjects: [...protectedObjects, ...nativeObjects], evidenceGroupCount: evidenceGroups.length, directionStructure: { label: direction === "NEUTRAL" ? "Cấu trúc chưa rõ" : `Xu hướng ${direction === "BULLISH" ? "tăng" : "giảm"}`, direction, reason: regime.payload?.state ?? "UNCLEAR", protectedLevel: structure.payload?.protectedLevel, latestEvent: structure.payload?.latestEvent, latestEventState: structure.payload?.latestEventState, latestEventId: structure.payload?.events.at(-1)?.id, invalidation: invalidation?.zone }, priceMap: { checkpoint, targetX, targetY: route.targetY, targetZ: route.targetZ, invalidation, obstacleCount: route.obstacles.length }, participationLiquidity: { label: volumeEnabled ? participation.payload?.state ?? "UNAVAILABLE" : "DISABLED", reason: !volumeEnabled ? "Nguồn volume đã tắt" : profile.payload?.source === "UNAVAILABLE" ? "Thiếu dữ liệu volume" : breakout?.payload?.quality && breakout.payload.quality !== "NOT_APPLICABLE" ? `Breakout ${breakout.payload.quality.toLowerCase()} · Volume Profile, Anchored Volume Profile, VWAP và AVWAP khả dụng` : "Volume Profile, Anchored Volume Profile, VWAP và AVWAP khả dụng", partial: volumeEnabled && profile.payload?.source === "UNAVAILABLE", poc: volumeEnabled && profile.payload?.poc ? { low: profile.payload.poc, high: profile.payload.poc } : undefined, liquidityZones: (pools.payload ?? []).slice(0, 2).map((pool) => pool.zone), sweepCount: (sweeps.payload ?? []).filter((event) => event.state === "SWEEP_CONFIRMED").length, breakoutQuality: breakout?.payload?.quality }, decisionScenario: { state: coverageBlocked || selectiveAbstains ? "NO_TRADE" : lifecycle.state, direction, confidence, createdAtCloseTime: lifecycle.createdAtCloseTime, confirmedAt: lifecycle.confirmedAt, retestTouchedAt: lifecycle.retestTouchedAt, reactionConfirmedAt: lifecycle.reactionConfirmedAt, reachedTargetIds: lifecycle.reachedTargets, weakeningReason: selectiveAbstains ? selectiveDecision.reasons.join("; ") : lifecycle.weakeningReason, invalidationReason: lifecycle.invalidationReason, branches, trigger, targetX, invalidation, ...(selectiveDecision ? { selectiveDecision: { status: selectiveDecision.status, reasons: selectiveDecision.reasons, requiredEvidencePassed: selectiveDecision.requiredEvidencePassed, calibrationPassed: selectiveDecision.calibrationPassed, routeQualityPassed: selectiveDecision.routeQualityPassed, rewardRisk: selectiveDecision.rewardRisk, policyVersion: selective?.config.mode } } : {}) } };
    validateFourTabSnapshot(snapshot); return snapshot;
  }
}