import type { BoundaryLifecycleEvaluation } from "@/alerts/boundary-lifecycle";
import type { Timeframe } from "@/data/tradingData";
import { boundaryLifecycleFacts } from "@/features/strategy/boundaryLifecycleFacts";
import type { StrategyFacts } from "@/features/strategy/ruleEngine";
import {
  evaluateStrategyScript,
  type StrategyFactHistoryFrame,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "@/features/strategy/strategyScript";

export const SCANNER_STRATEGY_FACTS = {
  score: "scanner.score",
  type: "scanner.type",
  price: "scanner.price",
  distancePercent: "scanner.distancePercent",
  touches: "scanner.touches",
  confirmedReactions: "scanner.confirmedReactions",
  rsi: "scanner.rsi",
  macd: "scanner.macd",
  volumeRatio: "scanner.volumeRatio",
  timeframe: "scanner.timeframe",
  symbol: "market.symbol",
  boundaryState: "boundary.candidate.state",
  boundaryReason: "boundary.candidate.reason",
  boundaryTransition: "boundary.candidate.transition",
  boundaryDistanceBps: "boundary.candidate.distanceBps",
  boundaryTouchedThisCandle: "boundary.candidate.touchedThisCandle",
  boundaryTouchCount: "boundary.candidate.touchCount",
  boundaryBreakStreak: "boundary.candidate.breakStreak",
  boundaryLastTouchedAt: "boundary.candidate.lastTouchedAt",
} as const;

export const SCANNER_MAX_CANDLES_AGO = 50;
const SCANNER_FACT_SET = new Set<string>(Object.values(SCANNER_STRATEGY_FACTS));
const SCANNER_OFFSET_FACT_SET = new Set<string>([
  SCANNER_STRATEGY_FACTS.rsi,
  SCANNER_STRATEGY_FACTS.macd,
  SCANNER_STRATEGY_FACTS.volumeRatio,
]);
const SCANNER_TIMEFRAME_ORDER: readonly Timeframe[] = [
  "1M", "5M", "15M", "30M", "1H", "2H", "4H", "6H", "8H", "12H", "1D", "1W",
];
const SCANNER_TIMEFRAME_SET = new Set<string>(SCANNER_TIMEFRAME_ORDER);

export interface ScannerStrategyProvenance {
  candleCutoff: number;
  snapshotIds: string[];
}

export interface ScannerStrategyCandidate {
  symbol: string;
  timeframe: Timeframe;
  score: number;
  type: "LONG" | "SHORT";
  price: number;
  distancePercent: number;
  touches: number;
  confirmedReactions: number;
  rsi?: number | null;
  macd?: number | null;
  volumeRatio?: number;
  provenance?: ScannerStrategyProvenance;
  /** Prior exact candle facts for supported temporal indicators. */
  factHistory?: readonly StrategyFactHistoryFrame[];
  /**
   * Only immutable zone-backed scanner sources may supply this. Dynamic
   * trendline candidates intentionally leave it undefined because replaying a
   * moving line as a static zone would create false historical evidence.
   */
  boundaryLifecycle?: BoundaryLifecycleEvaluation;
}

export interface ScannerMultiTimeframeEvaluation {
  representative: ScannerStrategyCandidate;
  evaluation: StrategyScriptEvaluation;
}

export function scannerStrategyFacts(candidate: ScannerStrategyCandidate): StrategyFacts {
  return {
    [SCANNER_STRATEGY_FACTS.score]: candidate.score,
    [SCANNER_STRATEGY_FACTS.type]: candidate.type,
    [SCANNER_STRATEGY_FACTS.price]: candidate.price,
    [SCANNER_STRATEGY_FACTS.distancePercent]: candidate.distancePercent,
    [SCANNER_STRATEGY_FACTS.touches]: candidate.touches,
    [SCANNER_STRATEGY_FACTS.confirmedReactions]: candidate.confirmedReactions,
    [SCANNER_STRATEGY_FACTS.rsi]: candidate.rsi,
    [SCANNER_STRATEGY_FACTS.macd]: candidate.macd,
    [SCANNER_STRATEGY_FACTS.volumeRatio]: candidate.volumeRatio,
    [SCANNER_STRATEGY_FACTS.timeframe]: candidate.timeframe,
    [SCANNER_STRATEGY_FACTS.symbol]: candidate.symbol,
    ...boundaryLifecycleFacts("boundary.candidate", candidate.boundaryLifecycle),
  };
}

export function scannerStrategyFactsForCandidates(candidates: readonly ScannerStrategyCandidate[]): StrategyFacts {
  const facts: StrategyFacts = {};
  for (const candidate of candidates) {
    const candidateFacts = scannerStrategyFacts(candidate);
    for (const [fact, value] of Object.entries(candidateFacts)) {
      facts[`${candidate.timeframe}:${fact}`] = value;
      if (fact === SCANNER_STRATEGY_FACTS.symbol) facts[fact] = value;
    }
  }
  return facts;
}

export function strategyAcceptsScannerSide(script: StrategyScript, side: ScannerStrategyCandidate["type"]): boolean {
  return script.entrySide === "BOTH" || script.entrySide === side;
}

export function scannerStrategyTimeframes(script: StrategyScript): Timeframe[] {
  const requested = new Set(
    script.conditions
      .map((condition) => condition.timeframe?.trim())
      .filter((timeframe): timeframe is string => Boolean(timeframe && SCANNER_TIMEFRAME_SET.has(timeframe))),
  );
  return SCANNER_TIMEFRAME_ORDER.filter((timeframe) => requested.has(timeframe));
}

function requiresScannerTimeframe(fact: string): boolean {
  return fact.startsWith("scanner.") || fact.startsWith("boundary.candidate.");
}

function lifecycleMatchesProvenance(candidate: ScannerStrategyCandidate): boolean {
  return !candidate.boundaryLifecycle
    || Boolean(candidate.provenance && candidate.boundaryLifecycle.candleCloseTime === candidate.provenance.candleCutoff);
}

/**
 * TrendSpider-style MTF Scanner semantics: a single scan may reference up to
 * three timeframes. Every scanner/boundary fact in MTF mode must state its
 * timeframe so values can never leak across frames.
 */
export function validateScannerStrategyScript(script: StrategyScript): string[] {
  const issues: string[] = [];
  const timeframes = new Set<string>();

  for (const condition of script.conditions) {
    if (!SCANNER_FACT_SET.has(condition.fact)) {
      issues.push(`UNSUPPORTED_SCANNER_FACT:${condition.id}`);
      continue;
    }
    const candlesAgo = condition.candlesAgo ?? 0;
    if (candlesAgo > 0 && !SCANNER_OFFSET_FACT_SET.has(condition.fact)) {
      issues.push(`SCANNER_OFFSET_UNSUPPORTED_FACT:${condition.id}`);
    }
    if (candlesAgo > SCANNER_MAX_CANDLES_AGO) {
      issues.push(`SCANNER_OFFSET_TOO_DEEP:${condition.id}`);
    }
    const timeframe = condition.timeframe?.trim();
    if (timeframe && !SCANNER_TIMEFRAME_SET.has(timeframe)) {
      issues.push(`UNSUPPORTED_SCANNER_TIMEFRAME:${condition.id}`);
      continue;
    }
    if (timeframe) timeframes.add(timeframe);
    if (script.timeframePolicy === "MULTI_TIMEFRAME" && requiresScannerTimeframe(condition.fact) && !timeframe) {
      issues.push(`SCANNER_TIMEFRAME_REQUIRED:${condition.id}`);
    }
  }

  if (script.timeframePolicy === "MULTI_TIMEFRAME") {
    if (timeframes.size < 2) issues.push("SCANNER_MULTI_TIMEFRAME_REQUIRES_TWO_FRAMES");
    if (timeframes.size > 3) issues.push("SCANNER_MULTI_TIMEFRAME_MAX_THREE_FRAMES");
  }

  return issues;
}

export function evaluateScannerStrategy(
  candidate: ScannerStrategyCandidate,
  script: StrategyScript,
): StrategyScriptEvaluation | null {
  if (!candidate.provenance || !strategyAcceptsScannerSide(script, candidate.type) || !lifecycleMatchesProvenance(candidate)) return null;
  const unscoped = scannerStrategyFacts(candidate);
  const scoped = scannerStrategyFactsForCandidates([candidate]);

  return evaluateStrategyScript(
    script,
    { ...unscoped, ...scoped },
    {
      symbol: candidate.symbol,
      timeframe: candidate.timeframe,
      candleCutoff: candidate.provenance.candleCutoff,
      snapshotIds: candidate.provenance.snapshotIds,
    },
    candidate.factHistory ?? [],
  );
}

export function evaluateMultiTimeframeScannerStrategy(
  candidates: readonly ScannerStrategyCandidate[],
  script: StrategyScript,
): ScannerMultiTimeframeEvaluation | null {
  if (script.timeframePolicy !== "MULTI_TIMEFRAME" || validateScannerStrategyScript(script).length > 0) return null;
  const requiredTimeframes = scannerStrategyTimeframes(script);
  if (requiredTimeframes.length < 2) return null;

  const byTimeframe = new Map<Timeframe, ScannerStrategyCandidate>();
  for (const candidate of candidates) byTimeframe.set(candidate.timeframe, candidate);
  const requiredCandidates = requiredTimeframes.map((timeframe) => byTimeframe.get(timeframe));
  if (requiredCandidates.some((candidate) => !candidate?.provenance || !lifecycleMatchesProvenance(candidate))) return null;

  const complete = requiredCandidates as ScannerStrategyCandidate[];
  const symbol = complete[0]?.symbol;
  if (!symbol || complete.some((candidate) => candidate.symbol !== symbol)) return null;
  if (script.entrySide !== "BOTH" && complete.some((candidate) => candidate.type !== script.entrySide)) return null;

  const representative = complete.slice().sort((left, right) =>
    right.score - left.score
    || right.confirmedReactions - left.confirmedReactions
    || left.distancePercent - right.distancePercent
    || SCANNER_TIMEFRAME_ORDER.indexOf(left.timeframe) - SCANNER_TIMEFRAME_ORDER.indexOf(right.timeframe),
  )[0];
  const provenance = complete.map((candidate) => candidate.provenance!);
  const evaluation = evaluateStrategyScript(
    script,
    scannerStrategyFactsForCandidates(complete),
    {
      symbol,
      timeframe: requiredTimeframes.join("+"),
      candleCutoff: Math.max(...provenance.map((item) => item.candleCutoff)),
      snapshotIds: provenance.flatMap((item) => item.snapshotIds),
    },
    complete.flatMap((candidate) => candidate.factHistory ?? []),
  );

  return { representative, evaluation };
}