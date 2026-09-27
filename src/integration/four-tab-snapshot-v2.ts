import type { EngineSnapshot, PriceZone } from "@/core/types";
import { fingerprint } from "../core/fingerprint";
import type { ChartObjectReference } from "./existing-engine-adapters";

export type EvidenceFamily = "MARKET_STRUCTURE" | "HORIZONTAL_STRUCTURE" | "VOLATILITY_REGIME" | "VWAP_VALUE" | "VOLUME_ACCEPTANCE" | "LIQUIDITY" | "BREAKOUT_QUALITY" | "FIBONACCI" | "PIVOT" | "TREND_GEOMETRY" | "ICHIMOKU_REGIME" | "DERIVATIVES_POSITIONING" | "ORDER_FLOW";
export interface AnalysisEvidence { id: string; engineId: string; engineSnapshotId: string; family: EvidenceFamily; direction: "BULLISH" | "BEARISH" | "NEUTRAL"; strength: number; independenceKey: string; plainReason: string; priceZone?: PriceZone; }
export interface RawPriceLevel { id: string; engineId: string; snapshotId: string; zone: PriceZone; strength: number; independenceKey: string; label: string; }
export interface LevelCluster { id: string; zone: PriceZone; members: readonly RawPriceLevel[]; independentSourceCount: number; strengthScore: number; }

export function deduplicateEvidence(evidence: readonly AnalysisEvidence[]): readonly AnalysisEvidence[] {
  const groups = new Map<string, AnalysisEvidence[]>();
  for (const item of evidence) { if (!item.independenceKey.trim() || !Number.isFinite(item.strength) || item.strength < 0 || item.strength > 1) throw new Error("Invalid analysis evidence"); groups.set(item.independenceKey, [...(groups.get(item.independenceKey) ?? []), item]); }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, group]) => [...group].sort((left, right) => right.strength - left.strength || left.engineId.localeCompare(right.engineId) || left.id.localeCompare(right.id))[0]);
}

export function clusterLevels(levels: readonly RawPriceLevel[], tolerance: number): readonly LevelCluster[] {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error("Invalid level-cluster tolerance");
  const clusters: LevelCluster[] = [];
  const identities = new Set<string>();
  for (const level of [...levels].sort((left, right) => left.zone.low - right.zone.low || left.zone.high - right.zone.high || left.engineId.localeCompare(right.engineId) || left.id.localeCompare(right.id))) {
    validateZone(level.zone, `level ${level.id}`);
    if (!level.id.trim() || !level.engineId.trim() || !level.snapshotId.trim() || !level.independenceKey.trim()) throw new Error("Invalid raw price level identity");
    if (!Number.isFinite(level.strength) || level.strength < 0 || level.strength > 1) throw new Error(`Invalid level strength: ${level.id}`);
    const identity = `${level.engineId}\u0000${level.snapshotId}\u0000${level.id}`; if (identities.has(identity)) throw new Error(`Duplicate raw price level: ${level.id}`); identities.add(identity);
    const cluster = clusters.find((candidate) => level.zone.low <= candidate.zone.high + tolerance && level.zone.high >= candidate.zone.low - tolerance);
    if (!cluster) clusters.push({ id: `cluster:${level.id}`, zone: level.zone, members: [level], independentSourceCount: 1, strengthScore: level.strength });
    else { const members = [...cluster.members, level].sort((left, right) => right.strength - left.strength || left.engineId.localeCompare(right.engineId) || left.id.localeCompare(right.id)); const keys = new Set(members.map((member) => member.independenceKey)); cluster.zone = { low: Math.min(cluster.zone.low, level.zone.low), high: Math.max(cluster.zone.high, level.zone.high) }; cluster.members = members; cluster.independentSourceCount = keys.size; cluster.strengthScore = Math.min(1, Math.max(...members.map((member) => member.strength)) + Math.max(0, keys.size - 1) * 0.1); }
  }
  return clusters;
}

export interface DirectionTabSnapshot { label: string; direction: "BULLISH" | "BEARISH" | "NEUTRAL"; reason: string; protectedLevel?: PriceZone; latestEvent?: "BOS_CONFIRMED" | "CHOCH_CONFIRMED"; latestEventState?: "AWAITING_RETEST" | "RETEST_CONFIRMED" | "RETEST_FAILED" | "CONTINUATION_CONFIRMED"; latestEventId?: string; invalidation?: PriceZone; }
export interface PriceMapTabSnapshot { checkpoint?: LevelCluster; targetX?: LevelCluster; targetY?: LevelCluster; targetZ?: LevelCluster; invalidation?: LevelCluster; obstacleCount?: number; }
export interface ParticipationTabSnapshot { label: string; reason: string; partial: boolean; poc?: PriceZone; liquidityZones?: readonly PriceZone[]; sweepCount?: number; breakoutQuality?: "NOT_APPLICABLE" | "FORMING" | "LOW" | "MEDIUM" | "HIGH"; }
export interface ScenarioBranch { type: "PRIMARY" | "ALTERNATIVE" | "NO_TRADE"; direction: "BULLISH" | "BEARISH" | "NEUTRAL"; reason: string; checkpoint?: LevelCluster; targetX?: LevelCluster; invalidation?: LevelCluster; }
export interface SelectiveDecisionDiagnostics { status: "UNASSESSED" | "ACCEPT" | "ABSTAIN"; reasons: readonly string[]; requiredEvidencePassed?: boolean; calibrationPassed?: boolean; routeQualityPassed?: boolean; rewardRisk?: number; policyVersion?: string; }
export interface ScenarioTabSnapshot { state: "WAIT" | "WATCH" | "FORMING" | "CONFIRMED" | "RETESTING" | "REACTION_CONFIRMED" | "WEAKENING" | "INVALIDATED" | "NO_TRADE"; direction: "BULLISH" | "BEARISH" | "NEUTRAL"; confidence: "Thấp" | "Trung bình" | "Khá" | "Cao"; createdAtCloseTime?: number; confirmedAt?: number; retestTouchedAt?: number; reactionConfirmedAt?: number; reachedTargetIds?: readonly string[]; weakeningReason?: string; invalidationReason?: string; branches?: readonly ScenarioBranch[]; trigger?: string; targetX?: LevelCluster; invalidation?: LevelCluster; selectiveDecision?: SelectiveDecisionDiagnostics; }
export interface DataCoverage { availableTimeframes: readonly string[]; missingTimeframes: readonly string[]; sourceCutoffs?: Readonly<Record<string, number>>; mtfContext?: { lowerTiming: "AVAILABLE" | "MISSING"; higherRegime: "AVAILABLE" | "MISSING"; counterTrend: boolean }; label: "ĐẦY ĐỦ" | "KHÁ ĐẦY ĐỦ" | "MỘT PHẦN" | "THIẾU DỮ LIỆU"; }
export interface FourTabAnalysisSnapshot { snapshotId: string; symbol: string; primaryTimeframe: string; asOfCloseTime: number; dataCoverage?: DataCoverage; engineSnapshotIds: Readonly<Record<string, string>>; retainedEngineSnapshotIds?: Readonly<Record<string, readonly string[]>>; evidenceGroupCount?: number; chartObjects?: readonly ChartObjectReference[]; directionStructure: DirectionTabSnapshot; priceMap: PriceMapTabSnapshot; participationLiquidity: ParticipationTabSnapshot; decisionScenario: ScenarioTabSnapshot; }

function validateZone(zone: PriceZone, label: string): void {
  if (!Number.isFinite(zone.low) || !Number.isFinite(zone.high) || zone.low > zone.high) throw new Error(`Invalid price zone: ${label}`);
}

function isUsableRouteCluster(cluster: LevelCluster | undefined): cluster is LevelCluster {
  return Boolean(
    cluster
    && cluster.id.trim()
    && Number.isFinite(cluster.zone.low)
    && Number.isFinite(cluster.zone.high)
    && cluster.zone.low <= cluster.zone.high,
  );
}

/** A route can only be acted on when its entry, target, and invalidation are complete and ordered. */
export function isActionableRoute(
  direction: "BULLISH" | "BEARISH" | "NEUTRAL",
  checkpoint: LevelCluster | undefined,
  targetX: LevelCluster | undefined,
  invalidation: LevelCluster | undefined,
): boolean {
  if (
    direction === "NEUTRAL"
    || !isUsableRouteCluster(checkpoint)
    || !isUsableRouteCluster(targetX)
    || !isUsableRouteCluster(invalidation)
  ) return false;

  return direction === "BULLISH"
    ? invalidation.zone.high < checkpoint.zone.low && targetX.zone.low > checkpoint.zone.high
    : invalidation.zone.low > checkpoint.zone.high && targetX.zone.high < checkpoint.zone.low;
}

function validateCluster(cluster: LevelCluster | undefined, label: string, engineSnapshotIds: Readonly<Record<string, string>>, retainedEngineSnapshotIds: Readonly<Record<string, readonly string[]>>): void {
  if (!cluster) return;
  if (!cluster.id.trim()) throw new Error(`Invalid level cluster identity: ${label}`);
  validateZone(cluster.zone, label);
  if (!Number.isInteger(cluster.independentSourceCount) || cluster.independentSourceCount < 1) throw new Error(`Invalid independent source count: ${label}`);
  if (!Number.isFinite(cluster.strengthScore) || cluster.strengthScore < 0 || cluster.strengthScore > 1) throw new Error(`Invalid cluster strength: ${label}`);
  if (cluster.members.length === 0) throw new Error(`Missing cluster provenance: ${label}`);
  const members = new Set<string>(); const independenceKeys = new Set<string>();
  for (const member of cluster.members) {
    validateZone(member.zone, `${label} member ${member.id}`);
    const identity = `${member.engineId}\u0000${member.snapshotId}\u0000${member.id}`;
    const sourceKnown = engineSnapshotIds[member.engineId] === member.snapshotId || (retainedEngineSnapshotIds[member.engineId] ?? []).includes(member.snapshotId);
    if (!member.id.trim() || !member.engineId.trim() || !member.snapshotId.trim() || !member.independenceKey.trim() || members.has(identity) || member.zone.low < cluster.zone.low || member.zone.high > cluster.zone.high || !Number.isFinite(member.strength) || member.strength < 0 || member.strength > 1 || !sourceKnown) throw new Error(`Invalid cluster member: ${label}`);
    members.add(identity); independenceKeys.add(member.independenceKey);
  }
  if (independenceKeys.size !== cluster.independentSourceCount) throw new Error(`Cluster provenance count mismatch: ${label}`);
  if (Math.min(...cluster.members.map((member) => member.zone.low)) !== cluster.zone.low || Math.max(...cluster.members.map((member) => member.zone.high)) !== cluster.zone.high) throw new Error(`Cluster zone provenance mismatch: ${label}`);
}

function sameCluster(left: LevelCluster | undefined, right: LevelCluster | undefined): boolean {
  if (!left || !right) return left === right;
  const identities = (cluster: LevelCluster) => cluster.members.map((member) => `${member.engineId}\u0000${member.snapshotId}\u0000${member.id}`).sort().join("\u0001");
  return left.id === right.id && left.zone.low === right.zone.low && left.zone.high === right.zone.high && identities(left) === identities(right);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, canonicalize(item)]));
}

export function validateFourTabSnapshot(snapshot: FourTabAnalysisSnapshot): void {
  if (!snapshot.snapshotId.trim() || !snapshot.symbol.trim() || !snapshot.primaryTimeframe.trim()) throw new Error("Invalid four-tab snapshot identity");
  if (!Number.isFinite(snapshot.asOfCloseTime) || snapshot.asOfCloseTime < 0) throw new Error("Invalid four-tab snapshot cutoff");
  for (const [engineId, snapshotId] of Object.entries(snapshot.engineSnapshotIds)) if (!engineId.trim() || !snapshotId.trim()) throw new Error("Invalid engine snapshot provenance");
  if (snapshot.evidenceGroupCount !== undefined && (!Number.isInteger(snapshot.evidenceGroupCount) || snapshot.evidenceGroupCount < 0)) throw new Error("Invalid evidence group count");
  const selectiveDecision = snapshot.decisionScenario.selectiveDecision;
  if (selectiveDecision) {
    if (!["UNASSESSED", "ACCEPT", "ABSTAIN"].includes(selectiveDecision.status)
      || !Array.isArray(selectiveDecision.reasons)
      || selectiveDecision.reasons.some((reason) => typeof reason !== "string" || !reason.trim())
      || (selectiveDecision.rewardRisk !== undefined && (!Number.isFinite(selectiveDecision.rewardRisk) || selectiveDecision.rewardRisk <= 0))
      || (selectiveDecision.policyVersion !== undefined && !selectiveDecision.policyVersion.trim())) {
      throw new Error("Invalid selective decision diagnostics");
    }
    if (selectiveDecision.status === "ABSTAIN" && snapshot.decisionScenario.state !== "NO_TRADE") throw new Error("Selective abstention must be no-trade");
    if (selectiveDecision.status === "ACCEPT" && snapshot.decisionScenario.state === "NO_TRADE") throw new Error("Selective accept cannot be no-trade");
  }
  if (snapshot.priceMap.obstacleCount !== undefined && (!Number.isInteger(snapshot.priceMap.obstacleCount) || snapshot.priceMap.obstacleCount < 0)) throw new Error("Invalid obstacle count");

  const chartObjectIds = new Set<string>();
  for (const object of snapshot.chartObjects ?? []) {
    if (!object.objectId.trim() || !object.sourceEngine.trim() || !object.sourceSnapshotId.trim() || chartObjectIds.has(object.objectId) || snapshot.engineSnapshotIds[object.sourceEngine] !== object.sourceSnapshotId) throw new Error("Invalid chart object provenance");
    chartObjectIds.add(object.objectId);
  }
  for (const [index, zone] of (snapshot.participationLiquidity.liquidityZones ?? []).entries()) validateZone(zone, `liquidity zone ${index}`);
  if (snapshot.participationLiquidity.poc) validateZone(snapshot.participationLiquidity.poc, "volume POC");
  if (snapshot.dataCoverage) {
    const available = new Set(snapshot.dataCoverage.availableTimeframes); const missing = new Set(snapshot.dataCoverage.missingTimeframes);
    if (available.size + missing.size === 0 || available.size !== snapshot.dataCoverage.availableTimeframes.length || missing.size !== snapshot.dataCoverage.missingTimeframes.length || [...available].some((timeframe) => !timeframe.trim() || missing.has(timeframe)) || [...missing].some((timeframe) => !timeframe.trim())) throw new Error("Invalid MTF data coverage");
    const cutoffs = snapshot.dataCoverage.sourceCutoffs ?? {};
    if ([...available].some((timeframe) => cutoffs[timeframe] === undefined)) throw new Error("Missing MTF source cutoff");
    for (const [timeframe, cutoff] of Object.entries(cutoffs)) if (!available.has(timeframe) || !Number.isFinite(cutoff) || cutoff < 0 || cutoff > snapshot.asOfCloseTime) throw new Error("Invalid MTF source cutoff");
    const full = missing.size === 0 && available.has(snapshot.primaryTimeframe);
    const partial = available.size > 0 && missing.size > 0 && available.has(snapshot.primaryTimeframe);
    if ((snapshot.dataCoverage.label === "ĐẦY ĐỦ" && !full)
      || ((snapshot.dataCoverage.label === "KHÁ ĐẦY ĐỦ" || snapshot.dataCoverage.label === "MỘT PHẦN") && !partial)
      || (snapshot.dataCoverage.label === "THIẾU DỮ LIỆU" && available.has(snapshot.primaryTimeframe))) throw new Error("MTF coverage label is inconsistent");
  }

  validateZone(snapshot.directionStructure.protectedLevel ?? { low: 0, high: 0 }, "protected level");
  if (snapshot.directionStructure.invalidation) validateZone(snapshot.directionStructure.invalidation, "structure invalidation");
  const retainedEngineSnapshotIds = snapshot.retainedEngineSnapshotIds ?? {};
  for (const [engineId, snapshotIds] of Object.entries(retainedEngineSnapshotIds)) {
    if (!engineId.trim() || !Array.isArray(snapshotIds) || snapshotIds.length === 0 || snapshotIds.some((snapshotId) => typeof snapshotId !== "string" || !snapshotId.trim()) || new Set(snapshotIds).size !== snapshotIds.length) {
      throw new Error("Invalid retained engine snapshot provenance");
    }
  }

  validateCluster(snapshot.priceMap.checkpoint, "price checkpoint", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  validateCluster(snapshot.priceMap.targetX, "price target X", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  validateCluster(snapshot.priceMap.targetY, "price target Y", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  validateCluster(snapshot.priceMap.targetZ, "price target Z", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  validateCluster(snapshot.priceMap.invalidation, "price invalidation", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  validateCluster(snapshot.decisionScenario.targetX, "scenario target X", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  validateCluster(snapshot.decisionScenario.invalidation, "scenario invalidation", snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
  for (const [index, branch] of (snapshot.decisionScenario.branches ?? []).entries()) {
    validateCluster(branch.checkpoint, `branch ${index} checkpoint`, snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
    validateCluster(branch.targetX, `branch ${index} target X`, snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
    validateCluster(branch.invalidation, `branch ${index} invalidation`, snapshot.engineSnapshotIds, retainedEngineSnapshotIds);
    if (branch.checkpoint && branch.targetX && branch.invalidation) {
      if (branch.direction === "BULLISH" && (branch.invalidation.zone.high >= branch.checkpoint.zone.low || branch.targetX.zone.low <= branch.checkpoint.zone.high)) {
        throw new Error(`Bullish branch ${index} price route is not ordered`);
      }
      if (branch.direction === "BEARISH" && (branch.invalidation.zone.low <= branch.checkpoint.zone.high || branch.targetX.zone.high >= branch.checkpoint.zone.low)) {
        throw new Error(`Bearish branch ${index} price route is not ordered`);
      }
    }
  }
  const retainedReferences = new Set<string>();
  const provenanceClusters = [
    snapshot.priceMap.checkpoint,
    snapshot.priceMap.targetX,
    snapshot.priceMap.targetY,
    snapshot.priceMap.targetZ,
    snapshot.priceMap.invalidation,
    snapshot.decisionScenario.targetX,
    snapshot.decisionScenario.invalidation,
    ...(snapshot.decisionScenario.branches ?? []).flatMap((branch) => [branch.checkpoint, branch.targetX, branch.invalidation]),
  ];
  for (const cluster of provenanceClusters) for (const member of cluster?.members ?? []) {
    if (snapshot.engineSnapshotIds[member.engineId] !== member.snapshotId) retainedReferences.add(`${member.engineId}\u0000${member.snapshotId}`);
  }
  for (const [engineId, snapshotIds] of Object.entries(retainedEngineSnapshotIds)) for (const snapshotId of snapshotIds) {
    if (!retainedReferences.has(`${engineId}\u0000${snapshotId}`)) throw new Error("Unused retained engine snapshot provenance");
  }

  const target = snapshot.priceMap.targetX; const scenarioTarget = snapshot.decisionScenario.targetX;
  if (!sameCluster(target, scenarioTarget)) throw new Error("Cross-tab target mismatch");
  const priceInvalidation = snapshot.priceMap.invalidation; const scenarioInvalidation = snapshot.decisionScenario.invalidation;
  if (!sameCluster(priceInvalidation, scenarioInvalidation)) throw new Error("Cross-tab invalidation mismatch");
  const checkpoint = snapshot.priceMap.checkpoint;
  if (snapshot.decisionScenario.direction === "BULLISH" && scenarioInvalidation && checkpoint && scenarioInvalidation.zone.high >= checkpoint.zone.low) throw new Error("Bullish invalidation is not below checkpoint");
  if (snapshot.decisionScenario.direction === "BEARISH" && scenarioInvalidation && checkpoint && scenarioInvalidation.zone.low <= checkpoint.zone.high) throw new Error("Bearish invalidation is not above checkpoint");
  const routeNodes = [checkpoint, snapshot.priceMap.targetX, snapshot.priceMap.targetY, snapshot.priceMap.targetZ].filter((cluster): cluster is LevelCluster => Boolean(cluster));
  for (let index = 1; index < routeNodes.length; index += 1) {
    const previous = routeNodes[index - 1]; const current = routeNodes[index];
    if (snapshot.decisionScenario.direction === "BULLISH" && current.zone.low <= previous.zone.high) throw new Error("Bullish targets are not ordered");
    if (snapshot.decisionScenario.direction === "BEARISH" && current.zone.high >= previous.zone.low) throw new Error("Bearish targets are not ordered");
  }

  const scenario = snapshot.decisionScenario;
  if (scenario.state !== "NO_TRADE" && scenario.direction !== snapshot.directionStructure.direction) throw new Error("Cross-tab direction mismatch");
  for (const branch of scenario.branches ?? []) {
    if (branch.type === "NO_TRADE" && branch.direction !== "NEUTRAL") throw new Error("Invalid no-trade branch direction");
    if (branch.type === "ALTERNATIVE" && scenario.direction !== "NEUTRAL" && branch.direction === scenario.direction) throw new Error("Invalid alternative branch direction");
  }
  const primaryBranches = scenario.branches?.filter((branch) => branch.type === "PRIMARY") ?? [];
  if (primaryBranches.length > 1 || (scenario.state === "NO_TRADE" && primaryBranches.length > 0)) throw new Error("Invalid primary scenario branches");
  const primaryBranch = primaryBranches[0];
  if (primaryBranch && (primaryBranch.direction !== scenario.direction
    || !sameCluster(snapshot.priceMap.checkpoint, primaryBranch.checkpoint)
    || !sameCluster(snapshot.priceMap.targetX, primaryBranch.targetX)
    || !sameCluster(snapshot.priceMap.invalidation, primaryBranch.invalidation))) throw new Error("Primary scenario provenance mismatch");
  if (primaryBranch && !isActionableRoute(primaryBranch.direction, primaryBranch.checkpoint, primaryBranch.targetX, primaryBranch.invalidation)) throw new Error("Primary scenario is not actionable");
  if (scenario.confirmedAt !== undefined && (!Number.isFinite(scenario.confirmedAt) || scenario.confirmedAt < 0 || scenario.confirmedAt > snapshot.asOfCloseTime)) throw new Error("Invalid scenario confirmation time");
  if (scenario.retestTouchedAt !== undefined && (!Number.isFinite(scenario.retestTouchedAt) || scenario.retestTouchedAt < (scenario.confirmedAt ?? 0) || scenario.retestTouchedAt > snapshot.asOfCloseTime)) throw new Error("Invalid scenario retest time");
  if (scenario.reactionConfirmedAt !== undefined && (!Number.isFinite(scenario.reactionConfirmedAt) || scenario.reactionConfirmedAt < (scenario.retestTouchedAt ?? scenario.confirmedAt ?? 0) || scenario.reactionConfirmedAt > snapshot.asOfCloseTime)) throw new Error("Invalid scenario reaction time");
  const reachedTargetIds = scenario.reachedTargetIds ?? [];
  if (new Set(reachedTargetIds).size !== reachedTargetIds.length || reachedTargetIds.some((id) => !id.trim() || ![snapshot.priceMap.targetX?.id, snapshot.priceMap.targetY?.id, snapshot.priceMap.targetZ?.id].includes(id))) throw new Error("Invalid reached target identity");
  if (scenario.createdAtCloseTime !== undefined && (!Number.isFinite(scenario.createdAtCloseTime) || scenario.createdAtCloseTime < 0 || scenario.createdAtCloseTime > snapshot.asOfCloseTime || (scenario.confirmedAt !== undefined && scenario.createdAtCloseTime > scenario.confirmedAt))) throw new Error("Invalid scenario creation time");
  if (scenario.state === "CONFIRMED") {
    if (scenario.confirmedAt === undefined || !scenario.trigger || !scenario.invalidation || !primaryBranch || !isActionableRoute(scenario.direction, snapshot.priceMap.checkpoint, snapshot.priceMap.targetX, snapshot.priceMap.invalidation)) throw new Error("Confirmed scenario is not actionable");
  }
  if (snapshot.dataCoverage?.label === "THIẾU DỮ LIỆU" && scenario.state !== "NO_TRADE") throw new Error("Incomplete coverage must be no-trade");
}

export function snapshotIdFromEngines(snapshots: readonly EngineSnapshot<unknown>[], integrationInputs?: unknown): string {
  const sources = snapshots.map((snapshot) => ({
    engineId: snapshot.engineId,
    engineVersion: snapshot.engineVersion,
    snapshotId: snapshot.snapshotId,
    sourceBarCutoffTime: snapshot.sourceBarCutoffTime,
  })).sort((left, right) => left.engineId.localeCompare(right.engineId)
    || left.engineVersion.localeCompare(right.engineVersion)
    || left.snapshotId.localeCompare(right.snapshotId)
    || left.sourceBarCutoffTime - right.sourceBarCutoffTime);
  return `four-tab:${fingerprint({ sources, integrationInputs: canonicalize(integrationInputs ?? null) })}`;
}
