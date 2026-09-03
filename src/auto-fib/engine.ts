import { buildAlternatingChain } from "./chain-builder";
import { fingerprint } from "@/core/fingerprint";
import { detectStructuralPoints } from "./distance-separated";
import { calculateFibLevels } from "./fib-math";
import { buildMoveIntervals } from "./interval-builder";
import { normalizeMoveInterval } from "./normalizer";
import { measureFibWickReactions } from "./reaction";
import type {
  AutoFibEngine,
  AutoFibSnapshot,
  EvaluateAutoFibRequest,
  EvaluateAutoFibResponse,
  NormalizedMove,
  RejectionEvent,
} from "./types";

export function sameAnchorPair(a: AutoFibSnapshot, b: AutoFibSnapshot, tickSize: number): boolean {
  return a.timeframe === b.timeframe
    && a.symbol === b.symbol
    && a.start.index === b.start.index
    && a.end.index === b.end.index
    && Math.abs(a.start.price - b.start.price) < tickSize / 2
    && Math.abs(a.end.price - b.end.price) < tickSize / 2
    && a.direction === b.direction
    && a.input === b.input
    && a.profile.analysisType === b.profile.analysisType
    && a.profile.profileVersion === b.profile.profileVersion;
}

export function selectLatestCompletedMove(moves: readonly NormalizedMove[], minimumBars = 0): NormalizedMove | null {
  return [...moves]
    .filter((move) => move.end.index - move.start.index >= minimumBars)
    .sort((a, b) => a.interval.completedAtIndex - b.interval.completedAtIndex
      || a.end.index - b.end.index
      || a.start.index - b.start.index)
    .at(-1) ?? null;
}

function validateRequest(request: EvaluateAutoFibRequest, candles: readonly EvaluateAutoFibRequest["candles"][number][]): void {
  if (!request.instrument.symbol.trim()) throw new Error("Auto Fib symbol is required");
  if (!(request.instrument.tickSize > 0) || !Number.isFinite(request.instrument.tickSize)) {
    throw new Error("Auto Fib tickSize must be a positive finite number");
  }
  if (!Number.isInteger(request.structuralProfile.candleDistance) || request.structuralProfile.candleDistance <= 0) {
    throw new Error("Auto Fib candleDistance must be a positive integer");
  }
  for (const [name, value] of [["leftWindow", request.structuralProfile.leftWindow], ["rightWindow", request.structuralProfile.rightWindow]] as const) {
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) throw new Error(`Auto Fib ${name} must be a non-negative integer`);
  }
  if (request.ratios.some((ratio) => !Number.isFinite(ratio))) throw new Error("Auto Fib ratios must be finite");
}

function snapshotContentMatches(a: AutoFibSnapshot, b: AutoFibSnapshot, tickSize: number): boolean {
  return a.snapshotId === b.snapshotId
    && sameAnchorPair(a, b, tickSize)
    && (a.completedAtIndex ?? a.end.confirmedAtIndex) === (b.completedAtIndex ?? b.end.confirmedAtIndex)
    && a.orientation === b.orientation
    && a.completionPolicyId === b.completionPolicyId
    && a.calculatedAt === b.calculatedAt
    && a.sourceBarCutoffIndex === b.sourceBarCutoffIndex
    && a.levels.length === b.levels.length
    && a.levels.every((level, index) => {
      const other = b.levels[index];
      return other !== undefined
        && level.ratio === other.ratio
        && Math.abs(level.rawPrice - other.rawPrice) < tickSize / 2
        && level.displayPrice === other.displayPrice;
    });
}

export const autoFibEngine: AutoFibEngine = {
  evaluate(request, previous = null): EvaluateAutoFibResponse {
    // Official engine inputs carry explicit closure provenance. Keep missing
    // flags out of the closed-only path rather than letting callers' clocks
    // decide whether a forming bar may alter structural anchors.
    const candles = request.currentBarPolicy === "closed-bars-only"
      ? request.candles.filter((candle) => candle.isClosed === true)
      : [...request.candles];
    validateRequest(request, candles);

    // Shared mode intentionally detects the interval from wick structure and
    // only applies the requested source while normalizing A/B anchors.
    const detectionInput = request.inputDetectionMode === "shared-interval-source-normalization"
      ? "wick"
      : request.input;
    const rawCandidates = detectStructuralPoints({
      candles,
      input: detectionInput,
      profileVersion: request.profile.profileVersion,
      profile: request.structuralProfile,
    });
    const collapsedChain = buildAlternatingChain(
      rawCandidates,
      request.structuralProfile.candleDistance,
      request.structuralProfile.equalExtremePolicy,
    );
    const candidateIntervals = buildMoveIntervals(collapsedChain);
    const completedIntervals: typeof candidateIntervals = [];
    const normalizedMoves: NormalizedMove[] = [];
    const rejectionEvents: RejectionEvent[] = [];

    for (const interval of candidateIntervals) {
      const result = request.completionPolicy.evaluate({
        candles,
        points: collapsedChain,
        candidateInterval: interval,
        input: request.input,
      });
      if (!result.completed || result.confirmedAtIndex === undefined) {
        rejectionEvents.push({
          stage: "completion",
          reason: "not-completed",
          indexes: [interval.structuralStartIndex, interval.structuralEndIndex],
          details: { reason: result.reason, ...result.metrics },
        });
        continue;
      }
      const rangeEndIndex = result.terminalExtremeIndex ?? interval.structuralEndIndex;
      if (!Number.isInteger(result.confirmedAtIndex)
        || !Number.isInteger(rangeEndIndex)
        || result.confirmedAtIndex < interval.structuralEndIndex
        || result.confirmedAtIndex >= candles.length
        || rangeEndIndex < interval.structuralEndIndex
        || rangeEndIndex > result.confirmedAtIndex) {
        rejectionEvents.push({
          stage: "completion",
          reason: "invalid-chronology",
          indexes: [interval.structuralStartIndex, interval.structuralEndIndex, rangeEndIndex, result.confirmedAtIndex],
          details: { reason: result.reason, ...result.metrics },
        });
        continue;
      }
      const completedInterval = {
        ...interval,
        rangeEndIndex,
        completedAtIndex: result.confirmedAtIndex,
        completionPolicyId: request.completionPolicy.id,
      };
      completedIntervals.push(completedInterval);
      const normalized = normalizeMoveInterval({
        candles,
        interval: completedInterval,
        input: request.input,
        completedAtIndex: result.confirmedAtIndex,
      });
      if (normalized) normalizedMoves.push(normalized);
      else {
        rejectionEvents.push({
          stage: "normalization",
          reason: "invalid-chronology",
          indexes: [interval.structuralStartIndex, interval.structuralEndIndex],
          details: {},
        });
      }
    }

    // The structural detector and alternating chain already enforce the
    // configured candle distance. Do not apply a second 2x distance gate here;
    // that would discard valid completed swings and make Auto Fib trail older
    // structure instead of selecting the latest completed move.
    const selectedMove = selectLatestCompletedMove(normalizedMoves);
    const previousCompatible = previous?.symbol === request.instrument.symbol
      && previous.timeframe === request.timeframe
      ? previous
      : null;
    const debugBase = {
      runId: `${request.instrument.symbol}:${request.timeframe}:${candles.at(-1)?.time ?? 0}`,
      timeframe: request.timeframe,
      evaluatedAt: candles.at(-1)?.time ?? 0,
      profile: request.profile,
      structuralProfile: request.structuralProfile,
      completionPolicyId: request.completionPolicy.id,
      rawCandidates,
      collapsedChain,
      candidateIntervals,
      completedIntervals,
      normalizedMoves,
      selectedMove,
      previousSnapshotId: previousCompatible?.snapshotId,
      rejectionEvents,
    };

    if (!selectedMove) {
      return { snapshot: null, reactions: [], debug: { ...debugBase, anchorChanged: previousCompatible !== null } };
    }

    const levels = calculateFibLevels({
      startPrice: selectedMove.start.price,
      endPrice: selectedMove.end.price,
      orientation: request.orientation,
      ratios: request.ratios,
      tickSize: request.instrument.tickSize,
    });
    const anchorProbe = {
      snapshotId: "",
      anchorVersion: 0,
      symbol: request.instrument.symbol,
      timeframe: request.timeframe,
      profile: request.profile,
      input: request.input,
      orientation: request.orientation,
      direction: selectedMove.direction,
      start: selectedMove.start,
      end: selectedMove.end,
      levels,
      calculatedAt: candles.at(-1)?.time ?? 0,
      sourceBarCutoffIndex: candles.length - 1,
      completionPolicyId: request.completionPolicy.id,
      completedAtIndex: selectedMove.interval.completedAtIndex,
    } satisfies AutoFibSnapshot;
    const anchorUnchanged = previousCompatible !== null
      && sameAnchorPair(anchorProbe, previousCompatible, request.instrument.tickSize);
    const anchorVersion = previousCompatible
      ? previousCompatible.anchorVersion + (anchorUnchanged ? 0 : 1)
      : 1;
    const snapshotId = `auto-fib:${fingerprint({
      symbol: request.instrument.symbol,
      timeframe: request.timeframe,
      profile: request.profile,
      structuralProfile: request.structuralProfile,
      input: request.input,
      inputDetectionMode: request.inputDetectionMode,
      orientation: request.orientation,
      completionPolicyId: request.completionPolicy.id,
      tickSize: request.instrument.tickSize,
      ratios: request.ratios,
      direction: selectedMove.direction,
      interval: selectedMove.interval,
      start: selectedMove.start,
      end: selectedMove.end,
    })}`;
    const candidate: AutoFibSnapshot = { ...anchorProbe, snapshotId, anchorVersion };
    const unchanged = previousCompatible !== null
      && snapshotContentMatches(candidate, previousCompatible, request.instrument.tickSize);
    const snapshot = unchanged ? previousCompatible : candidate;

    return {
      snapshot,
      reactions: measureFibWickReactions(snapshot, candles, request.instrument.tickSize),
      debug: { ...debugBase, anchorChanged: !anchorUnchanged },
    };
  },
};
