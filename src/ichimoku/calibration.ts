import type { IchimokuAnalysisSnapshot } from "./types";
export interface CalibrationBucket { readonly key: string; readonly samples: number; readonly successes: number; }
export interface CalibratedProbability { readonly value: number; readonly samples: number; readonly method: "empirical"; }
export function calibrate(bucket: CalibrationBucket, minimumSamples = 100): CalibratedProbability | undefined {
  if (!Number.isInteger(minimumSamples) || minimumSamples <= 0) throw new Error("minimumSamples must be positive");
  if (!Number.isInteger(bucket.samples) || bucket.samples < 0) throw new Error("samples must be a non-negative integer");
  if (!Number.isInteger(bucket.successes) || bucket.successes < 0 || bucket.successes > bucket.samples) {
    throw new Error("successes must be between zero and samples");
  }
  if (bucket.samples < minimumSamples) return undefined;
  return { value: bucket.successes / bucket.samples, samples: bucket.samples, method: "empirical" };
}
export function assertNoLookahead(snapshot: IchimokuAnalysisSnapshot, sourceBarCutoffIndex: number, candleTimes: readonly number[]) {
  if (!Number.isInteger(sourceBarCutoffIndex) || sourceBarCutoffIndex < 0 || sourceBarCutoffIndex >= candleTimes.length) {
    throw new Error("Source cutoff index is out of range");
  }
  if (snapshot.candleTime !== candleTimes[sourceBarCutoffIndex]) throw new Error("Snapshot candle is beyond source cutoff");
  if (snapshot.provisional) throw new Error("Provisional snapshot cannot be used as official backtest output");
}
