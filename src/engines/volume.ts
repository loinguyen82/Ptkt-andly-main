import { buildSnapshot, candleFingerprint } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type Candle, type EngineSnapshot, type PriceZone } from "@/core/types";

export interface VwapPoint { time: number; value: number; }
export interface VwapResult { points: readonly VwapPoint[]; current: number | null; source: "EXCHANGE_VOLUME" | "TICK_VOLUME" | "UNAVAILABLE"; }
export function calculateVwap(context: AnalysisContext, anchorTime?: number): EngineSnapshot<VwapResult> { if (anchorTime !== undefined && !Number.isFinite(anchorTime)) throw new Error("VWAP anchorTime must be finite"); const candles = confirmedCandles(context.candles, context.asOfCloseTime).filter((candle) => anchorTime === undefined || candle.openTime >= anchorTime); let volumeTotal = 0; let weightedTotal = 0; const points = candles.map((candle) => { const typical = (candle.high + candle.low + candle.close) / 3; volumeTotal += candle.volume; weightedTotal += typical * candle.volume; return { time: candle.closeTime, value: volumeTotal ? weightedTotal / volumeTotal : typical }; }); const source = candles.length && candles.some((candle) => candle.volume > 0) ? "EXCHANGE_VOLUME" : "UNAVAILABLE"; return buildSnapshot({ engineId: "VWAP", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { anchorTime: anchorTime ?? null }, payload: { points: source === "UNAVAILABLE" ? [] : points, current: source === "UNAVAILABLE" ? null : points.at(-1)?.value ?? null, source } }); }

export type ProfileAllocation = "LOWER_TIMEFRAME" | "PRIMARY_RANGE_FALLBACK" | "UNAVAILABLE";
export interface VolumeProfileNode { type: "HVN" | "LVN"; zone: PriceZone; strength: number; }
export interface VolumeProfileResult { poc: number | null; valueArea: PriceZone | null; hvn: readonly number[]; lvn: readonly number[]; nodes: readonly VolumeProfileNode[]; bins: readonly { low: number; high: number; volume: number }[]; source: "EXCHANGE_VOLUME" | "UNAVAILABLE"; allocation: ProfileAllocation; lowerCoverage: number; }
export interface VolumeProfileOptions { binCount?: number; valueFraction?: number; lowerCandles?: readonly Candle[]; }

function lowerTimeframeCoverage(
  primaryCandles: readonly Candle[],
  lowerCandles: readonly Candle[],
): { ratio: number; contiguous: boolean } {
  let totalDuration = 0;
  let coveredDuration = 0;
  let contiguous = primaryCandles.length > 0;

  for (const primary of primaryCandles) {
    totalDuration += primary.closeTime - primary.openTime + 1;
    const contained = lowerCandles.filter(
      (candle) =>
        candle.openTime >= primary.openTime && candle.closeTime <= primary.closeTime,
    );
    if (!contained.length) {
      contiguous = false;
      continue;
    }

    let intervalStart = contained[0].openTime;
    let intervalEnd = contained[0].closeTime + 1;
    for (const candle of contained.slice(1)) {
      const nextStart = candle.openTime;
      const nextEnd = candle.closeTime + 1;
      if (nextStart > intervalEnd) {
        coveredDuration += intervalEnd - intervalStart;
        intervalStart = nextStart;
        intervalEnd = nextEnd;
        contiguous = false;
      } else {
        intervalEnd = Math.max(intervalEnd, nextEnd);
      }
    }
    coveredDuration += intervalEnd - intervalStart;
  }

  return {
    ratio: totalDuration > 0 ? Math.min(1, coveredDuration / totalDuration) : 0,
    contiguous,
  };
}

export function calculateVolumeProfile(context: AnalysisContext, options: VolumeProfileOptions = {}): EngineSnapshot<VolumeProfileResult> {
  const binCount = options.binCount ?? 24; const valueFraction = options.valueFraction ?? 0.7; const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  if (!Number.isInteger(binCount) || binCount <= 0) throw new Error("Volume profile binCount must be a positive integer");
  if (!Number.isFinite(valueFraction) || valueFraction <= 0 || valueFraction > 1) throw new Error("Volume profile valueFraction must be in (0, 1]");
  if (!Number.isFinite(context.tickSize) || context.tickSize <= 0) throw new Error("Volume profile tickSize must be positive and finite");
  const lower = options.lowerCandles ? confirmedCandles(options.lowerCandles, context.asOfCloseTime) : [];
  const identityConfig = {
    binCount,
    valueFraction,
    tickSize: context.tickSize,
    lowerCandleFingerprint: candleFingerprint(lower, context.asOfCloseTime),
  };
  const empty = { poc: null, valueArea: null, hvn: [], lvn: [], nodes: [], bins: [], source: "UNAVAILABLE" as const, allocation: "UNAVAILABLE" as const, lowerCoverage: 0 };
  if (!candles.length || !candles.some((candle) => candle.volume > 0)) return buildSnapshot({ engineId: "VOLUME_PROFILE", engineVersion: "2.3.0", candles, asOfCloseTime: context.asOfCloseTime, config: identityConfig, payload: empty });
  const lowerByPrimary = lower.filter((candle) => candles.some((primary) => candle.openTime >= primary.openTime && candle.closeTime <= primary.closeTime));
  const coverage = lowerTimeframeCoverage(candles, lowerByPrimary);
  const lowerCoverage = coverage.ratio;
  const allocation: ProfileAllocation = lowerCoverage >= 0.95 && coverage.contiguous ? "LOWER_TIMEFRAME" : "PRIMARY_RANGE_FALLBACK";
  const config = { ...identityConfig, allocation };
  const allocated = allocation === "LOWER_TIMEFRAME" ? lowerByPrimary : candles;
  const low = Math.min(...allocated.map((candle) => candle.low)); const high = Math.max(...allocated.map((candle) => candle.high));
  if (!Number.isFinite(low) || !Number.isFinite(high)) return buildSnapshot({ engineId: "VOLUME_PROFILE", engineVersion: "2.3.0", candles, asOfCloseTime: context.asOfCloseTime, config, payload: empty });
  if (high === low) { const binLow = Math.floor(low / context.tickSize) * context.tickSize; const bin = { low: binLow, high: binLow + context.tickSize, volume: allocated.reduce((sum, candle) => sum + candle.volume, 0) }; const payload: VolumeProfileResult = { poc: (bin.low + bin.high) / 2, valueArea: { low: bin.low, high: bin.high }, hvn: [], lvn: [], nodes: [], bins: [bin], source: "EXCHANGE_VOLUME", allocation, lowerCoverage }; return buildSnapshot({ engineId: "VOLUME_PROFILE", engineVersion: "2.3.0", candles, asOfCloseTime: context.asOfCloseTime, config, payload }); }
  const rawWidth = (high - low) / binCount; const width = Math.max(context.tickSize, Math.ceil(rawWidth / context.tickSize) * context.tickSize); const alignedLow = Math.floor(low / context.tickSize) * context.tickSize; const count = Math.max(1, Math.ceil((high - alignedLow) / width)); const volumes = Array.from({ length: count }, () => 0);
  for (const candle of allocated) { const first = Math.max(0, Math.floor((candle.low - alignedLow) / width)); const last = Math.min(count - 1, Math.floor((candle.high - alignedLow) / width)); const share = candle.volume / Math.max(1, last - first + 1); for (let index = first; index <= last; index += 1) volumes[index] += share; }
  const bins = volumes.map((volume, index) => ({ low: alignedLow + index * width, high: alignedLow + (index + 1) * width, volume })); const pocIndex = volumes.indexOf(Math.max(...volumes)); const total = volumes.reduce((sum, volume) => sum + volume, 0); let included = volumes[pocIndex]; let left = pocIndex; let right = pocIndex;
  while (included < total * valueFraction && (left > 0 || right < bins.length - 1)) { const nextLeft = left > 0 ? volumes[left - 1] : -1; const nextRight = right < bins.length - 1 ? volumes[right + 1] : -1; if (nextRight >= nextLeft) { right += 1; included += volumes[right]; } else { left -= 1; included += volumes[left]; } }
  const smoothed = volumes.map((volume, index) => (volumes[index - 1] ?? volume) * .25 + volume * .5 + (volumes[index + 1] ?? volume) * .25); const max = Math.max(...smoothed, 1); const nodes: VolumeProfileNode[] = [];
  for (let index = 1; index < bins.length - 1; index += 1) { const prominence = Math.abs(smoothed[index] - (smoothed[index - 1] + smoothed[index + 1]) / 2) / max; if (prominence < .08) continue; const type = smoothed[index] > smoothed[index - 1] && smoothed[index] > smoothed[index + 1] ? "HVN" : smoothed[index] < smoothed[index - 1] && smoothed[index] < smoothed[index + 1] ? "LVN" : undefined; if (type) nodes.push({ type, zone: { low: bins[index].low, high: bins[index].high }, strength: Math.min(1, prominence * 4) }); }
  return buildSnapshot({ engineId: "VOLUME_PROFILE", engineVersion: "2.3.0", candles, asOfCloseTime: context.asOfCloseTime, config, payload: { poc: (bins[pocIndex].low + bins[pocIndex].high) / 2, valueArea: { low: bins[left].low, high: bins[right].high }, hvn: nodes.filter((node) => node.type === "HVN").map((node) => (node.zone.low + node.zone.high) / 2), lvn: nodes.filter((node) => node.type === "LVN").map((node) => (node.zone.low + node.zone.high) / 2), nodes, bins, source: "EXCHANGE_VOLUME", allocation, lowerCoverage } });
}
export type ParticipationState = "STRONG" | "MODERATE" | "WEAK" | "ABSORPTION" | "EXHAUSTION" | "UNAVAILABLE";
export function assessParticipation(context: AnalysisContext, period = 20): EngineSnapshot<{ state: ParticipationState; relativeVolume: number | null }> { if (!Number.isInteger(period) || period <= 0) throw new Error("Participation period must be a positive integer"); const candles = confirmedCandles(context.candles, context.asOfCloseTime); const current = candles.at(-1); const history = candles.slice(-period - 1, -1); const average = history.length ? history.reduce((sum, candle) => sum + candle.volume, 0) / history.length : 0; const averageRange = history.length ? history.reduce((sum, candle) => sum + candle.high - candle.low, 0) / history.length : 0; const relativeVolume = current && average > 0 ? current.volume / average : null; const currentRange = current ? current.high - current.low : 0; const bodyRatio = currentRange > 0 && current ? Math.abs(current.close - current.open) / currentRange : 0; const state: ParticipationState = relativeVolume === null ? "UNAVAILABLE" : relativeVolume >= 1.5 && averageRange > 0 && currentRange <= averageRange * 0.7 ? "ABSORPTION" : relativeVolume >= 1.8 && averageRange > 0 && currentRange >= averageRange * 1.8 && bodyRatio <= 0.35 ? "EXHAUSTION" : relativeVolume > 1.8 ? "STRONG" : relativeVolume > 1.1 ? "MODERATE" : "WEAK"; return buildSnapshot({ engineId: "PARTICIPATION", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { period }, payload: { state, relativeVolume } }); }
