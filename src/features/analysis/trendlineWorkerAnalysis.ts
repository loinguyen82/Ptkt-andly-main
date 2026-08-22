import { fingerprint } from "@/core/fingerprint";
import {
  type EngineInput,
  type EngineOutput,
} from "@/spidertrend-auto-trendline";
import {
  buildTrendlineEngineInput,
  emptyTrendlineOutput,
  type TrendlineAnalysisRequest,
} from "./trendlineAnalysis";
import { analyzeTrendlineRuntime } from "./trendlineRuntime";

export interface PreparedTrendlineWorkerAnalysis {
  key: string;
  input: EngineInput;
  closedCandleCount: number;
}

/**
 * Produces the identity used to guard asynchronous publications. Forming
 * candles are intentionally excluded because the engine is closed-bar only.
 */
export function prepareTrendlineWorkerAnalysis(
  request: TrendlineAnalysisRequest,
): PreparedTrendlineWorkerAnalysis {
  const input = buildTrendlineEngineInput(request);
  const closedCandles = input.candles.filter((candle) => candle.closed);
  return {
    input,
    closedCandleCount: closedCandles.length,
    key: fingerprint({
      symbol: input.symbol,
      timeframe: input.timeframe,
      tickSize: input.tickSize,
      candles: closedCandles,
      settings: input.settings ?? null,
    }),
  };
}

/**
 * The worker and synchronous paths must consume exactly the same native
 * input. External confluence is attached by `trendlineAnalysisFromOutput`,
 * never by the core engine.
 */
export function safeSynchronousTrendlineOutput(
  prepared: PreparedTrendlineWorkerAnalysis,
): EngineOutput {
  try {
    return analyzeTrendlineRuntime({ input: prepared.input });
  } catch {
    return emptyTrendlineOutput(
      prepared.input.symbol,
      prepared.input.timeframe,
      prepared.closedCandleCount,
      "AUTO_TRENDLINE_SYNC_FALLBACK_FAILED",
    );
  }
}
