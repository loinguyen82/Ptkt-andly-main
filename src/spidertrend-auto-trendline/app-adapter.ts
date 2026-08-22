import type { Candle, EngineInput, EngineOutput, QualityMode, RenderableTrendline, TradeSignal } from "./types.js";
import { fingerprint } from "@/core/fingerprint";
import { generateTradeSignals } from "./signals.js";
import { toRenderable } from "./renderer.js";
import { AutoTrendlineWorkerController } from "./runtime/controller.js";

export interface TrendlineChartLayer {
  atomicReplace(lines: readonly RenderableTrendline[]): void;
  clear(): void;
}
export interface SignalChartLayer {
  atomicReplace(signals: readonly TradeSignal[]): void;
  clear(): void;
}

export class AutoTrendlineAppAdapter {
  private latest?: EngineOutput;
  constructor(
    private readonly controller: AutoTrendlineWorkerController,
    private readonly trendlineLayer: TrendlineChartLayer,
    private readonly signalLayer: SignalChartLayer
  ) {}

  async update(input: EngineInput, quality: QualityMode = "MOST_RELEVANT"): Promise<EngineOutput | null> {
    const output = await this.controller.analyze(input);
    if (!output) return null;
    const closed = input.candles.filter(c => c.closed);
    const currentIndex = closed.length - 1;
    const currentTime = closed[currentIndex]?.time ?? 0;
    const lines = quality === "ALL" ? output.allLines : quality === "MORE_LINES" ? output.moreLines : output.mostRelevantLines;
    const renderable = toRenderable(lines, currentIndex, currentTime, quality);
    const signals = generateTradeSignals({ symbol: input.symbol, timeframe: input.timeframe, candles: input.candles, lines: output.mostRelevantLines, tickSize: input.tickSize });
    this.trendlineLayer.atomicReplace(renderable);
    this.signalLayer.atomicReplace(signals);
    this.latest = output;
    return output;
  }

  shouldRecompute(previous: readonly Candle[], next: readonly Candle[]): boolean;
  shouldRecompute(previous: EngineInput, next: EngineInput): boolean;
  shouldRecompute(previous: readonly Candle[] | EngineInput, next: readonly Candle[] | EngineInput): boolean {
    const identity = (value: readonly Candle[] | EngineInput) => {
      if (Array.isArray(value)) return fingerprint(value.filter((candle) => candle.closed));
      const input = value as EngineInput;
      return fingerprint({
        symbol: input.symbol,
        timeframe: input.timeframe,
        tickSize: input.tickSize,
        candles: input.candles.filter((candle) => candle.closed),
        settings: input.settings ?? {},
      });
    };
    return identity(previous) !== identity(next);
  }

  onViewportChanged(): void { /* render transform only; no analysis */ }
  clear(): void { this.controller.cancel(); this.trendlineLayer.clear(); this.signalLayer.clear(); this.latest = undefined; }
}
