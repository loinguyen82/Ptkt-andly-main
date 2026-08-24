import type { Timeframe } from "@/data/tradingData";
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
