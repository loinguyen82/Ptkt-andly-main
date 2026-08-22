import type { Candle, EngineSnapshot } from "./types";

function stable(value: unknown): string {
  const canonicalize = (item: unknown): unknown => {
    if (typeof item === "number") return Number.isFinite(item) ? Number(item.toPrecision(14)) : item;
    if (Array.isArray(item)) return item.map(canonicalize);
    if (item instanceof Date) return item.toJSON();
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => [key, canonicalize(nested)]));
  };
  return JSON.stringify(canonicalize(value)) ?? "undefined";
}

export function fingerprint(value: unknown): string {
  let hash = 2166136261;
  for (const character of stable(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function candleFingerprint(candles: readonly Candle[], cutoff: number): string {
  return fingerprint(candles.filter((candle) => candle.closeTime <= cutoff));
}

export function buildSnapshot<T>(args: {
  engineId: string;
  engineVersion: string;
  candles: readonly Candle[];
  asOfCloseTime: number;
  config: unknown;
  payload: T | null;
  provisional?: boolean;
}): EngineSnapshot<T> {
  const available = args.candles.filter((candle) => candle.closeTime <= args.asOfCloseTime);
  const sourceBarCutoffIndex = available.length - 1;
  const inputFingerprint = candleFingerprint(args.candles, args.asOfCloseTime);
  const configFingerprint = fingerprint(args.config);
  const snapshotId = fingerprint({ engine: args.engineId, version: args.engineVersion, inputFingerprint, configFingerprint, asOf: args.asOfCloseTime });
  return { engineId: args.engineId, engineVersion: args.engineVersion, snapshotId, sourceBarCutoffIndex, sourceBarCutoffTime: available.at(-1)?.closeTime ?? 0, asOfCloseTime: args.asOfCloseTime, inputFingerprint, configFingerprint, provisional: args.provisional ?? false, payload: args.payload };
}
