import { calculateDailyPivot } from "./calculator";
import type { DailyBar, PivotLevelKey, PivotLevels, PivotMethod } from "./types";

export type HybridPivotRailKey = Exclude<PivotLevelKey, "p">;

export interface PivotReactionCandle {
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  isClosed: boolean;
}

export interface PivotHybridTrainingSession {
  /** Completed Daily bar that generated this session's candidate Pivot levels. */
  reference: DailyBar;
  effectivePeriodId: string;
  effectiveStartMs: number;
  effectiveEndMs: number;
  /** Closed intraday candles belonging to the effective period. */
  candles: readonly PivotReactionCandle[];
}

export interface PivotHybridSelectorOptions {
  centerMethod?: PivotMethod;
  candidateMethods?: readonly PivotMethod[];
  minimumTrainingSessions?: number;
  minimumTouchEpisodes?: number;
  touchToleranceTicks?: number;
  minimumWickFraction?: number;
  dedupeToleranceTicks?: number;
  minimumRailGapTicks?: number;
}

export interface PivotHybridCandidateStat {
  method: PivotMethod;
  sourceLevel: HybridPivotRailKey;
  touchEpisodes: number;
  wickRejections: number;
  holds: number;
  falseBreaks: number;
  score: number;
}

export interface PivotHybridProvenance {
  method: PivotMethod;
  sourceLevel: HybridPivotRailKey;
  price: number;
  stat?: PivotHybridCandidateStat;
}

export interface PivotHybridSelection {
  /** Composite levels for the next effective Daily period. */
  levels: PivotLevels;
  /** The standard method that owns the central P anchor. */
  centerMethod: PivotMethod;
  /** Representative canonical method for each final composite rail. */
  sourceByLevel: Partial<Record<PivotLevelKey, PivotMethod>>;
  /** Original source slot before physical-price sorting renamed the final rail. */
  sourceLevelByLevel: Partial<Record<HybridPivotRailKey, HybridPivotRailKey>>;
  /** All canonical sources that collapse into the same physical price zone. */
  provenanceByLevel: Partial<Record<HybridPivotRailKey, readonly PivotHybridProvenance[]>>;
  /** Score of the representative source. Duplicate sources are never summed. */
  statsByLevel: Partial<Record<HybridPivotRailKey, PivotHybridCandidateStat>>;
  eligibleTrainingSessions: number;
  selectionTimeMs: number;
}

interface CurrentCandidate {
  method: PivotMethod;
  sourceLevel: HybridPivotRailKey;
  price: number;
  stat: PivotHybridCandidateStat;
}

interface PhysicalRailCluster {
  anchorPrice: number;
  representative: CurrentCandidate;
  members: CurrentCandidate[];
}

const DEFAULT_METHODS: readonly PivotMethod[] = ["classic", "fibonacci", "woodie", "camarilla", "demark"];
const SUPPORT_KEYS: readonly HybridPivotRailKey[] = ["s1", "s2", "s3", "s4"];
const RESISTANCE_KEYS: readonly HybridPivotRailKey[] = ["r1", "r2", "r3", "r4"];
const METHOD_ORDER = new Map(DEFAULT_METHODS.map((method, index) => [method, index]));
const LEVEL_ORDER = new Map([...SUPPORT_KEYS, ...RESISTANCE_KEYS].map((level, index) => [level, index]));

function finiteCandle(candle: PivotReactionCandle): boolean {
  return candle.isClosed === true
    && [candle.timeMs, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)
    && candle.low <= Math.min(candle.open, candle.close)
    && candle.high >= Math.max(candle.open, candle.close);
}

function validReference(reference: DailyBar): boolean {
  return reference.resolution === "D"
    && reference.isComplete === true
    && [reference.startTimeMs, reference.open, reference.high, reference.low, reference.close].every(Number.isFinite)
    && reference.high >= reference.low;
}

function railPrice(levels: PivotLevels, level: HybridPivotRailKey): number | undefined {
  const value = levels[level];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isSupport(level: HybridPivotRailKey): boolean {
  return level.startsWith("s");
}

function touches(candle: PivotReactionCandle, price: number, tolerance: number): boolean {
  return candle.low <= price + tolerance && candle.high >= price - tolerance;
}

function wickRejects(
  candle: PivotReactionCandle,
  support: boolean,
  price: number,
  tickSize: number,
  minimumWickFraction: number,
): boolean {
  const range = candle.high - candle.low;
  if (!(range > 0)) return false;
  const minimumWick = Math.max(tickSize * 2, range * minimumWickFraction);
  if (support) {
    const lowerWick = Math.min(candle.open, candle.close) - candle.low;
    return candle.close >= price && lowerWick >= minimumWick;
  }
  const upperWick = candle.high - Math.max(candle.open, candle.close);
  return candle.close <= price && upperWick >= minimumWick;
}

function scoreCandidate(
  method: PivotMethod,
  sourceLevel: HybridPivotRailKey,
  sessions: readonly PivotHybridTrainingSession[],
  tickSize: number,
  touchToleranceTicks: number,
  minimumWickFraction: number,
): PivotHybridCandidateStat {
  const tolerance = tickSize * touchToleranceTicks;
  const support = isSupport(sourceLevel);
  let touchEpisodes = 0;
  let wickRejections = 0;
  let holds = 0;
  let falseBreaks = 0;

  for (const session of sessions) {
    const generated = calculateDailyPivot(
      method,
      session.reference.open,
      session.reference.high,
      session.reference.low,
      session.reference.close,
    );
    const price = railPrice(generated, sourceLevel);
    if (price === undefined) continue;

    let insideEpisode = false;
    let episodeRejected = false;
    let episodeHeld = false;
    let episodeBroke = false;

    const closeEpisode = () => {
      if (!insideEpisode) return;
      touchEpisodes += 1;
      if (episodeRejected) wickRejections += 1;
      if (episodeHeld) holds += 1;
      if (episodeBroke) falseBreaks += 1;
      insideEpisode = false;
      episodeRejected = false;
      episodeHeld = false;
      episodeBroke = false;
    };

    const candles = [...session.candles].sort((left, right) => left.timeMs - right.timeMs);
    for (const candle of candles) {
      if (
        !finiteCandle(candle)
        || candle.timeMs < session.effectiveStartMs
        || candle.timeMs >= session.effectiveEndMs
      ) {
        closeEpisode();
        continue;
      }
      if (!touches(candle, price, tolerance)) {
        closeEpisode();
        continue;
      }

      insideEpisode = true;
      if (wickRejects(candle, support, price, tickSize, minimumWickFraction)) episodeRejected = true;
      if (support) {
        if (candle.close >= price - tolerance) episodeHeld = true;
        if (candle.close < price - tolerance) episodeBroke = true;
      } else {
        if (candle.close <= price + tolerance) episodeHeld = true;
        if (candle.close > price + tolerance) episodeBroke = true;
      }
    }
    closeEpisode();
  }

  if (touchEpisodes === 0) {
    return { method, sourceLevel, touchEpisodes, wickRejections, holds, falseBreaks, score: 0 };
  }

  const rejectionRate = wickRejections / touchEpisodes;
  const holdRate = holds / touchEpisodes;
  const falseBreakRate = falseBreaks / touchEpisodes;
  // Deliberately interpretable prototype: reward same-candle wick rejection
  // and closes that hold the rail; penalize closes through it. No future bar
  // after the touch is required to score an episode.
  const score = 2 * rejectionRate + 0.5 * holdRate - 1.5 * falseBreakRate;
  return { method, sourceLevel, touchEpisodes, wickRejections, holds, falseBreaks, score };
}

function eligibleSessions(
  sessions: readonly PivotHybridTrainingSession[],
  selectionTimeMs: number,
): PivotHybridTrainingSession[] {
  return sessions.filter((session) => {
    if (!validReference(session.reference)) return false;
    if (![session.effectiveStartMs, session.effectiveEndMs].every(Number.isFinite)) return false;
    if (!(session.effectiveStartMs < session.effectiveEndMs)) return false;
    if (session.effectiveEndMs > selectionTimeMs) return false;
    const referenceKnownBy = session.reference.endTimeMs ?? session.reference.startTimeMs;
    return referenceKnownBy <= session.effectiveStartMs;
  });
}

function uniqueMethods(methods: readonly PivotMethod[]): PivotMethod[] {
  return [...new Set(methods)];
}

function candidateRank(left: CurrentCandidate, right: CurrentCandidate): number {
  return right.stat.score - left.stat.score
    || right.stat.touchEpisodes - left.stat.touchEpisodes
    || (METHOD_ORDER.get(left.method) ?? 999) - (METHOD_ORDER.get(right.method) ?? 999)
    || (LEVEL_ORDER.get(left.sourceLevel) ?? 999) - (LEVEL_ORDER.get(right.sourceLevel) ?? 999);
}

function clusterPhysicalRails(
  candidates: readonly CurrentCandidate[],
  dedupeTolerance: number,
): PhysicalRailCluster[] {
  const sorted = [...candidates].sort((left, right) => left.price - right.price || candidateRank(left, right));
  const clusters: PhysicalRailCluster[] = [];

  for (const candidate of sorted) {
    const cluster = clusters.find((item) => Math.abs(candidate.price - item.anchorPrice) <= dedupeTolerance);
    if (!cluster) {
      clusters.push({ anchorPrice: candidate.price, representative: candidate, members: [candidate] });
      continue;
    }
    cluster.members.push(candidate);
    if (candidateRank(candidate, cluster.representative) < 0) cluster.representative = candidate;
  }

  return clusters;
}

function selectDistinctClusters(
  clusters: readonly PhysicalRailCluster[],
  minimumGap: number,
): PhysicalRailCluster[] {
  const ranked = [...clusters].sort((left, right) => candidateRank(left.representative, right.representative));
  const selected: PhysicalRailCluster[] = [];
  for (const cluster of ranked) {
    const price = cluster.representative.price;
    if (selected.some((existing) => Math.abs(existing.representative.price - price) < minimumGap)) continue;
    selected.push(cluster);
    if (selected.length === 4) break;
  }
  return selected;
}

function canonicalFallback(
  centerMethod: PivotMethod,
  center: PivotLevels,
  keys: readonly HybridPivotRailKey[],
): PhysicalRailCluster[] {
  return keys.flatMap((sourceLevel) => {
    const price = railPrice(center, sourceLevel);
    if (price === undefined) return [];
    const stat: PivotHybridCandidateStat = {
      method: centerMethod,
      sourceLevel,
      touchEpisodes: 0,
      wickRejections: 0,
      holds: 0,
      falseBreaks: 0,
      score: 0,
    };
    const candidate: CurrentCandidate = { method: centerMethod, sourceLevel, price, stat };
    return [{ anchorPrice: price, representative: candidate, members: [candidate] }];
  });
}

function provenance(cluster: PhysicalRailCluster, includeStats: boolean): readonly PivotHybridProvenance[] {
  return [...cluster.members]
    .sort(candidateRank)
    .map((member) => ({
      method: member.method,
      sourceLevel: member.sourceLevel,
      price: member.price,
      ...(includeStats ? { stat: member.stat } : {}),
    }));
}

function assignSide(
  levels: PivotLevels,
  finalKeys: readonly HybridPivotRailKey[],
  clusters: readonly PhysicalRailCluster[],
  support: boolean,
  sourceByLevel: Partial<Record<PivotLevelKey, PivotMethod>>,
  sourceLevelByLevel: Partial<Record<HybridPivotRailKey, HybridPivotRailKey>>,
  provenanceByLevel: Partial<Record<HybridPivotRailKey, readonly PivotHybridProvenance[]>>,
  statsByLevel: Partial<Record<HybridPivotRailKey, PivotHybridCandidateStat>>,
  includeStats: boolean,
): void {
  const ordered = [...clusters].sort((left, right) => support
    ? right.representative.price - left.representative.price
    : left.representative.price - right.representative.price);

  ordered.slice(0, finalKeys.length).forEach((cluster, index) => {
    const finalKey = finalKeys[index];
    const representative = cluster.representative;
    levels[finalKey] = representative.price;
    sourceByLevel[finalKey] = representative.method;
    sourceLevelByLevel[finalKey] = representative.sourceLevel;
    provenanceByLevel[finalKey] = provenance(cluster, includeStats);
    if (includeStats) statsByLevel[finalKey] = representative.stat;
  });
}

/**
 * Experimental composite Pivot selector.
 *
 * The selector never invents a sixth formula. It scores canonical source
 * rails, deduplicates sources that resolve to the same (or nearly the same)
 * physical price, then ranks distinct price rails. Final S1/S2/... and
 * R1/R2/... labels describe distance from one stable P anchor; provenance
 * keeps the original method + source-slot identities visible.
 */
export function selectHybridDailyPivot(
  currentReference: DailyBar,
  trainingSessions: readonly PivotHybridTrainingSession[],
  tickSize: number,
  selectionTimeMs: number,
  options: PivotHybridSelectorOptions = {},
): PivotHybridSelection {
  if (!validReference(currentReference)) throw new Error("Hybrid Pivot current reference must be a completed Daily bar");
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Hybrid Pivot tickSize must be positive and finite");
  if (!Number.isFinite(selectionTimeMs)) throw new Error("Hybrid Pivot selection time must be finite");
  const currentKnownBy = currentReference.endTimeMs ?? currentReference.startTimeMs;
  if (currentKnownBy > selectionTimeMs) throw new Error("Hybrid Pivot cannot use a Daily reference that was not complete at selection time");

  const centerMethod = options.centerMethod ?? "classic";
  const methods = uniqueMethods(options.candidateMethods ?? DEFAULT_METHODS);
  if (!methods.includes(centerMethod)) methods.unshift(centerMethod);
  const minimumTrainingSessions = options.minimumTrainingSessions ?? 10;
  const minimumTouchEpisodes = options.minimumTouchEpisodes ?? 3;
  const touchToleranceTicks = options.touchToleranceTicks ?? 5;
  const minimumWickFraction = options.minimumWickFraction ?? 0.25;
  const dedupeToleranceTicks = options.dedupeToleranceTicks ?? 2;
  const minimumRailGapTicks = options.minimumRailGapTicks ?? 2;

  if (!Number.isInteger(minimumTrainingSessions) || minimumTrainingSessions < 0) throw new Error("Hybrid Pivot minimumTrainingSessions must be a non-negative integer");
  if (!Number.isInteger(minimumTouchEpisodes) || minimumTouchEpisodes < 0) throw new Error("Hybrid Pivot minimumTouchEpisodes must be a non-negative integer");
  if (!Number.isFinite(touchToleranceTicks) || touchToleranceTicks < 0) throw new Error("Hybrid Pivot touchToleranceTicks must be non-negative");
  if (!Number.isFinite(minimumWickFraction) || minimumWickFraction < 0 || minimumWickFraction > 1) throw new Error("Hybrid Pivot minimumWickFraction must be between 0 and 1");
  if (!Number.isFinite(dedupeToleranceTicks) || dedupeToleranceTicks < 0) throw new Error("Hybrid Pivot dedupeToleranceTicks must be non-negative");
  if (!Number.isFinite(minimumRailGapTicks) || minimumRailGapTicks < 0) throw new Error("Hybrid Pivot minimumRailGapTicks must be non-negative");

  const sessions = eligibleSessions(trainingSessions, selectionTimeMs);
  const enoughTraining = sessions.length >= minimumTrainingSessions;
  const currentByMethod = new Map<PivotMethod, PivotLevels>();
  const stats = new Map<string, PivotHybridCandidateStat>();

  for (const method of methods) {
    currentByMethod.set(method, calculateDailyPivot(
      method,
      currentReference.open,
      currentReference.high,
      currentReference.low,
      currentReference.close,
    ));
    for (const sourceLevel of [...SUPPORT_KEYS, ...RESISTANCE_KEYS]) {
      stats.set(
        `${method}:${sourceLevel}`,
        scoreCandidate(method, sourceLevel, sessions, tickSize, touchToleranceTicks, minimumWickFraction),
      );
    }
  }

  const center = currentByMethod.get(centerMethod)!;
  const currentCandidates = (sourceKeys: readonly HybridPivotRailKey[], support: boolean): CurrentCandidate[] => {
    if (!enoughTraining) return [];
    return methods.flatMap((method) => sourceKeys.flatMap((sourceLevel) => {
      const stat = stats.get(`${method}:${sourceLevel}`)!;
      if (stat.touchEpisodes < minimumTouchEpisodes) return [];
      const price = railPrice(currentByMethod.get(method)!, sourceLevel);
      if (price === undefined) return [];
      if (support ? price >= center.p : price <= center.p) return [];
      return [{ method, sourceLevel, price, stat }];
    }));
  };

  const dedupeTolerance = tickSize * dedupeToleranceTicks;
  const minimumGap = tickSize * minimumRailGapTicks;
  const supportSelected = selectDistinctClusters(
    clusterPhysicalRails(currentCandidates(SUPPORT_KEYS, true), dedupeTolerance),
    minimumGap,
  );
  const resistanceSelected = selectDistinctClusters(
    clusterPhysicalRails(currentCandidates(RESISTANCE_KEYS, false), dedupeTolerance),
    minimumGap,
  );

  const finalSupports = supportSelected.length > 0
    ? supportSelected
    : canonicalFallback(centerMethod, center, SUPPORT_KEYS);
  const finalResistances = resistanceSelected.length > 0
    ? resistanceSelected
    : canonicalFallback(centerMethod, center, RESISTANCE_KEYS);

  const nearestSupport = [...finalSupports].sort((left, right) => right.representative.price - left.representative.price)[0];
  const nearestResistance = [...finalResistances].sort((left, right) => left.representative.price - right.representative.price)[0];
  if (!nearestSupport || !nearestResistance) throw new Error("Hybrid Pivot center method must define S1 and R1");

  const levels: PivotLevels = {
    p: center.p,
    s1: nearestSupport.representative.price,
    r1: nearestResistance.representative.price,
  };
  const sourceByLevel: Partial<Record<PivotLevelKey, PivotMethod>> = { p: centerMethod };
  const sourceLevelByLevel: Partial<Record<HybridPivotRailKey, HybridPivotRailKey>> = {};
  const provenanceByLevel: Partial<Record<HybridPivotRailKey, readonly PivotHybridProvenance[]>> = {};
  const statsByLevel: Partial<Record<HybridPivotRailKey, PivotHybridCandidateStat>> = {};

  assignSide(
    levels,
    SUPPORT_KEYS,
    finalSupports,
    true,
    sourceByLevel,
    sourceLevelByLevel,
    provenanceByLevel,
    statsByLevel,
    supportSelected.length > 0,
  );
  assignSide(
    levels,
    RESISTANCE_KEYS,
    finalResistances,
    false,
    sourceByLevel,
    sourceLevelByLevel,
    provenanceByLevel,
    statsByLevel,
    resistanceSelected.length > 0,
  );

  return {
    levels,
    centerMethod,
    sourceByLevel,
    sourceLevelByLevel,
    provenanceByLevel,
    statsByLevel,
    eligibleTrainingSessions: sessions.length,
    selectionTimeMs,
  };
}
