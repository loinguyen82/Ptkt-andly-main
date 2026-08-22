import { confirmedCandles, type Candle } from "@/core/types";
import { ScenarioEngineV2, type ScenarioDirection } from "@/integration/scenario-engine-v2";
import type { LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { labelOutcome, type ScenarioOutcome } from "./replay-runner";
import { ScenarioTraceRecorder, type ScenarioReplayTrace } from "./scenario-trace";
export function replayScenarioLifecycle(input: { symbol: string; timeframe: string; direction: ScenarioDirection; candles: readonly Candle[]; trigger?: LevelCluster; invalidation?: LevelCluster; targetX?: LevelCluster; structureClear: boolean }): ScenarioReplayTrace {
  const engine = new ScenarioEngineV2();
  const recorder = new ScenarioTraceRecorder(`${input.symbol}:${input.timeframe}:${input.direction}`);
  const candles = confirmedCandles(input.candles, Number.MAX_SAFE_INTEGER);
  let confirmedIndex = -1;
  let entryPrice: number | undefined;
  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    const scenario = engine.update({ symbol: input.symbol, timeframe: input.timeframe, direction: input.direction, asOfCloseTime: candle.closeTime, close: candle.close, trigger: input.trigger, invalidation: input.invalidation, targetX: input.targetX, structureClear: input.structureClear });
    recorder.record(candle, scenario.state);
    if (confirmedIndex < 0 && scenario.state === "CONFIRMED") { confirmedIndex = index; entryPrice = candle.close; }
  }
  const outcome: ScenarioOutcome | undefined = confirmedIndex >= 0 && input.targetX && input.invalidation && input.direction !== "NEUTRAL"
    ? labelOutcome(candles.slice(confirmedIndex + 1), (input.targetX.zone.low + input.targetX.zone.high) / 2, (input.invalidation.zone.low + input.invalidation.zone.high) / 2, input.direction === "BULLISH", entryPrice)
    : undefined;
  return recorder.finish(outcome);
}
