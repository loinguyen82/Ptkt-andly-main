import type { HistoricalFactFrameBuild } from "./historicalFactFrames";
import {
  leveragedLadderPlanFromFourTabSnapshot,
  runLeveragedLadderReplay,
  type LeveragedLadderPlan,
  type LeveragedLadderReplayConfig,
  type LeveragedLadderReplayResult,
} from "./leveragedLadderReplay";
import {
  evaluateStrategyScript,
  maxStrategyCandlesAgo,
  strategyScriptHash,
  type StrategyFactHistoryFrame,
  type StrategyScript,
} from "./strategyScript";
import type { StrategyFactFrame, StrategyReplayBar } from "./strategyTester";

export interface LeveragedLadderStrategyTesterConfig extends LeveragedLadderReplayConfig {
  timeframe: string;
  entryScript: StrategyScript;
}

export interface LeveragedLadderStrategyTesterResult {
  replay: LeveragedLadderReplayResult;
  entryScriptHash: string;
  evaluatedCutoffs: number;
  readySignals: number;
  actionablePlans: number;
  skippedReadyWithoutRoute: number;
  skippedDirectionMismatch: number;
}

function factHistoryBefore(
  bars: readonly StrategyReplayBar[],
  framesByCutoff: ReadonlyMap<number, StrategyFactFrame>,
  currentIndex: number,
  timeframe: string,
  maximumOffset: number,
): StrategyFactHistoryFrame[] {
  if (maximumOffset <= 0) return [];
  const start = Math.max(0, currentIndex - maximumOffset);
  return bars.slice(start, currentIndex).map((bar) => {
    const frame = framesByCutoff.get(bar.closeTime);
    return {
      timeframe,
      candleCutoff: bar.closeTime,
      facts: frame?.facts ?? {},
      snapshotIds: frame?.snapshotIds,
    };
  });
}

function assertHistoricalAlignment(historical: HistoricalFactFrameBuild): void {
  if (historical.frames.length !== historical.snapshots.length) {
    throw new Error("Leveraged ladder historical frames/snapshots are not aligned");
  }
  for (let index = 0; index < historical.frames.length; index += 1) {
    if (historical.frames[index]!.candleCutoff !== historical.snapshots[index]!.asOfCloseTime) {
      throw new Error("Leveraged ladder historical snapshot cutoff mismatch");
    }
  }
}

export function runLeveragedLadderStrategyTester(
  config: LeveragedLadderStrategyTesterConfig,
  historical: HistoricalFactFrameBuild,
): LeveragedLadderStrategyTesterResult {
  const symbol = config.symbol.trim().toUpperCase();
  const timeframe = config.timeframe.trim();
  if (!symbol) throw new Error("Leveraged ladder strategy symbol is required");
  if (!timeframe) throw new Error("Leveraged ladder strategy timeframe is required");
  assertHistoricalAlignment(historical);

  const framesByCutoff = new Map<number, StrategyFactFrame>();
  for (const frame of historical.frames) {
    if (framesByCutoff.has(frame.candleCutoff)) throw new Error("Duplicate leveraged ladder historical fact cutoff");
    framesByCutoff.set(frame.candleCutoff, frame);
  }
  const snapshotsByCutoff = new Map(historical.snapshots.map((snapshot) => [snapshot.asOfCloseTime, snapshot] as const));
  const maximumOffset = maxStrategyCandlesAgo(config.entryScript);
  const plans: LeveragedLadderPlan[] = [];
  let evaluatedCutoffs = 0;
  let readySignals = 0;
  let skippedReadyWithoutRoute = 0;
  let skippedDirectionMismatch = 0;

  for (let index = 0; index < historical.bars.length; index += 1) {
    const bar = historical.bars[index]!;
    const frame = framesByCutoff.get(bar.closeTime);
    if (!frame) continue;
    evaluatedCutoffs += 1;
    const evaluation = evaluateStrategyScript(config.entryScript, frame.facts, {
      symbol,
      timeframe,
      candleCutoff: frame.candleCutoff,
      snapshotIds: frame.snapshotIds,
    }, factHistoryBefore(historical.bars, framesByCutoff, index, timeframe, maximumOffset));
    if (!evaluation.ready) continue;
    readySignals += 1;

    const snapshot = snapshotsByCutoff.get(frame.candleCutoff);
    if (!snapshot) throw new Error("Leveraged ladder ready signal has no aligned Four-Tab snapshot");
    const plan = leveragedLadderPlanFromFourTabSnapshot(snapshot, `leveraged-ladder:${evaluation.evaluationId}`);
    if (!plan) {
      skippedReadyWithoutRoute += 1;
      continue;
    }
    if (config.entryScript.entrySide !== "BOTH" && config.entryScript.entrySide !== plan.direction) {
      skippedDirectionMismatch += 1;
      continue;
    }
    plans.push(plan);
  }

  return {
    replay: runLeveragedLadderReplay(config, historical.bars, plans),
    entryScriptHash: strategyScriptHash(config.entryScript),
    evaluatedCutoffs,
    readySignals,
    actionablePlans: plans.length,
    skippedReadyWithoutRoute,
    skippedDirectionMismatch,
  };
}
