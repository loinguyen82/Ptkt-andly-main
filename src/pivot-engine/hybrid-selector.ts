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
  minimumRailGapTicks?: number;
}

export interface PivotHybridCandidateStat {
  method: PivotMethod;
  level: HybridPivotRailKey;
  touchEpisodes: number;
  wickRejections: number;
  holds: number;
  falseBreaks: number;
  score: number;
}

export interface PivotHybridSelection {
  /** Composite levels for the next effective Daily period. */
  levels: PivotLevels;
  /** The standard method that owns the central P anchor. */
  centerMethod: PivotMethod;
  sourceByLevel: Partial<Record<PivotLevelKey, PivotMethod>>;
  statsByLevel: Partial<Record<HybridPivotRailKey, PivotHybridCandidateStat>>;
  eligibleTrainingSessions: number;
  selectionTimeMs: number;
}

const DEFAULT_METHODS: readonly PivotMethod[] = ["classic", "fibonacci", "woodie", "camarilla", "demark"];
const SUPPORT_KEYS: readonly HybridPivotRailKey[] = ["s1", "s2", "s3", "s4"];
const RESISTANCE_KEYS: readonly HybridPivotRailKey[] = ["r1", "r2", "r3", "r4"];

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
  level: HybridPivotRailKey,
  sessions: readonly PivotHybridTrainingSession[],
  tickSize: number,
  touchToleranceTicks: number,
  minimumWickFraction: number,
): PivotHybridCandidateStat {
  const tolerance = tickSize * touchToleranceTicks;
  const support = isSupport(level);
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
    const price = railPrice(generated, level);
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
    return { method, level, touchEpisodes, wickRejections, holds, falseBreaks, score: 0 };
  }

  const rejectionRate = wickRejections / touchEpisodes;
  const holdRate = holds / touchEpisodes;
  const falseBreakRate = falseBreaks / touchEpisodes;
  // Keep the prototype deliberately interpretable: reward wick rejection and
  // closes that hold the rail, penalize closes through it. No future bars are
  // required to score an episode.
  const score = 2 * rejectionRate + 0.5 * holdRate - 1.5 * falseBreakRate;
  return { method, level, touchEpisodes, wickRejections, holds, falseBreaks, score };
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

function rankedCandidates(
  level: HybridPivotRailKey,
  methods: readonly PivotMethod[],
  stats: ReadonlyMap<string, PivotHybridCandidateStat>,
  minimumTouchEpisodes: number,
  enoughTraining: boolean,
): PivotHybridCandidateStat[] {
  if (!enoughTraining) return [];
  const methodRank = new Map(methods.map((method, index) => [method, index]));
  return methods
    .map((method) => stats.get(`${method}:${level}`))
    .filter((candidate): candidate is PivotHybridCandidateStat => Boolean(candidate))
    .filter((candidate) => candidate.touchEpisodes >= minimumTouchEpisodes)
    .sort((left, right) => right.score - left.score
      || right.touchEpisodes - left.touchEpisodes
      || (methodRank.get(left.method) ?? 999) - (methodRank.get(right.method) ?? 999));
}

function selectRail(
  level: HybridPivotRailKey,
  previousPrice: number,
  support: boolean,
  currentByMethod: ReadonlyMap<PivotMethod, PivotLevels>,
  ranked: readonly PivotHybridCandidateStat[],
  fallbackMethod: PivotMethod,
  minimumGap: number,
): { price: number; method: PivotMethod; stat?: PivotHybridCandidateStat } | undefined {
  const tried = new Set<PivotMethod>();
  const ordered = [
    ...ranked.map((candidate) => ({ method: candidate.method, stat: candidate })),
    { method: fallbackMethod, stat: undefined },
  ];

  for (const candidate of ordered) {
    if (tried.has(candidate.method)) continue;
    tried.add(candidate.method);
    const levels = currentByMethod.get(candidate.method);
    if (!levels) continue;
    const price = railPrice(levels, level);
    if (price === undefined) continue;
    const validOrder = support
      ? price <= previousPrice - minimumGap
      : price >= previousPrice + minimumGap;
    if (!validOrder) continue;
    return { price, method: candidate.method, ...(candidate.stat ? { stat: candidate.stat } : {}) };
  }
  return undefined;
}

/**
 * Experimental composite Pivot selector.
 *
 * It does not invent a sixth Pivot formula. Each rail is still calculated by
 * one of the five canonical methods, but the source method may differ by rail
 * based only on completed historical sessions. P stays owned by centerMethod
 * so the composite ladder has one stable anchor.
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
  const minimumRailGapTicks = options.minimumRailGapTicks ?? 2;
  if (!Number.isInteger(minimumTrainingSessions) || minimumTrainingSessions < 0) throw new Error("Hybrid Pivot minimumTrainingSessions must be a non-negative integer");
  if (!Number.isInteger(minimumTouchEpisodes) || minimumTouchEpisodes < 0) throw new Error("Hybrid Pivot minimumTouchEpisodes must be a non-negative integer");
  if (!Number.isFinite(touchToleranceTicks) || touchToleranceTicks < 0) throw new Error("Hybrid Pivot touchToleranceTicks must be non-negative");
  if (!Number.isFinite(minimumWickFraction) || minimumWickFraction < 0 || minimumWickFraction > 1) throw new Error("Hybrid Pivot minimumWickFraction must be between 0 and 1");
  if (!Number.isFinite(minimumRailGapTicks) || minimumRailGapTicks < 0) throw new Error("Hybrid Pivot minimumRailGapTicks must be non-negative");

  const sessions = eligibleSessions(trainingSessions, selectionTimeMs);
  const enoughTraining = sessions.length >= minimumTrainingSessions;
  const stats = new Map<string, PivotHybridCandidateStat>();
  for (const method of methods) {
    for (const level of [...SUPPORT_KEYS, ...RESISTANCE_KEYS]) {
      const stat = scoreCandidate(method, level, sessions, tickSize, touchToleranceTicks, minimumWickFraction);
      stats.set(`${method}:${level}`, stat);
    }
  }

  const currentByMethod = new Map<PivotMethod, PivotLevels>();
  for (const method of methods) {
    currentByMethod.set(method, calculateDailyPivot(
      method,
      currentReference.open,
      currentReference.high,
      currentReference.low,
      currentReference.close,
    ));
  }
  const center = currentByMethod.get(centerMethod)!;
  const levels: PivotLevels = { p: center.p, r1: center.r1, s1: center.s1 };
  const sourceByLevel: Partial<Record<PivotLevelKey, PivotMethod>> = { p: centerMethod };
  const statsByLevel: Partial<Record<HybridPivotRailKey, PivotHybridCandidateStat>> = {};
  const minimumGap = tickSize * minimumRailGapTicks;

  let previousSupport = center.p;
  for (const level of SUPPORT_KEYS) {
    const selected = selectRail(
      level,
      previousSupport,
      true,
      currentByMethod,
      rankedCandidates(level, methods, stats, minimumTouchEpisodes, enoughTraining),
      centerMethod,
      minimumGap,
    );
    if (!selected) continue;
    levels[level] = selected.price;
    sourceByLevel[level] = selected.method;
    if (selected.stat) statsByLevel[level] = selected.stat;
    previousSupport = selected.price;
  }

  let previousResistance = center.p;
  for (const level of RESISTANCE_KEYS) {
    const selected = selectRail(
      level,
      previousResistance,
      false,
      currentByMethod,
      rankedCandidates(level, methods, stats, minimumTouchEpisodes, enoughTraining),
      centerMethod,
      minimumGap,
    );
    if (!selected) continue;
    levels[level] = selected.price;
    sourceByLevel[level] = selected.method;
    if (selected.stat) statsByLevel[level] = selected.stat;
    previousResistance = selected.price;
  }

  return {
    levels,
    centerMethod,
    sourceByLevel,
    statsByLevel,
    eligibleTrainingSessions: sessions.length,
    selectionTimeMs,
  };
}
