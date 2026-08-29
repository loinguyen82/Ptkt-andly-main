import type { BoundaryLifecycleEvaluation } from "@/alerts/boundary-lifecycle";
import type { Timeframe } from "@/data/tradingData";
import { boundaryLifecycleFacts } from "@/features/strategy/boundaryLifecycleFacts";
import type { StrategyFacts } from "@/features/strategy/ruleEngine";
import {
  evaluateStrategyScript,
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
  provenance?: ScannerStrategyProvenance;
  /**
   * Optional only for scanner sources backed by an immutable price boundary.
   * Dynamic trendline candidates intentionally leave this undefined because a
   * static replay would misrepresent their historical geometry.
   */
  boundaryLifecycle?: BoundaryLifecycleEvaluation;
}

export function scannerStrategyFacts(candidate: ScannerStrategyCandidate): StrategyFacts {
  return {
    [SCANNER_STRATEGY_FACTS.score]: candidate.score,
    [SCANNER_STRATEGY_FACTS.type]: candidate.type,
    [SCANNER_STRATEGY_FACTS.price]: candidate.price,
    [SCANNER_STRATEGY_FACTS.distancePercent]: candidate.distancePercent,
    [SCANNER_STRATEGY_FACTS.touches]: candidate.touches,
    [SCANNER_STRATEGY_FACTS.confirmedReactions]: candidate.confirmedReactions,
    [SCANNER_STRATEGY_FACTS.timeframe]: candidate.timeframe,
    [SCANNER_STRATEGY_FACTS.symbol]: candidate.symbol,
    ...boundaryLifecycleFacts("boundary.candidate", candidate.boundaryLifecycle),
  };
}

export function strategyAcceptsScannerSide(script: StrategyScript, side: ScannerStrategyCandidate["type"]): boolean {
  return script.entrySide === "BOTH" || script.entrySide === side;
}

export function evaluateScannerStrategy(
  candidate: ScannerStrategyCandidate,
  script: StrategyScript,
): StrategyScriptEvaluation | null {
  if (!candidate.provenance || !strategyAcceptsScannerSide(script, candidate.type)) return null;
  if (
    candidate.boundaryLifecycle
    && candidate.boundaryLifecycle.candleCloseTime !== candidate.provenance.candleCutoff
  ) return null;

  return evaluateStrategyScript(
    script,
    scannerStrategyFacts(candidate),
    {
      symbol: candidate.symbol,
      timeframe: candidate.timeframe,
      candleCutoff: candidate.provenance.candleCutoff,
      snapshotIds: candidate.provenance.snapshotIds,
    },
  );
}
