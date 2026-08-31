import type { FibLevel, FibOrientation } from "./types";

export function roundToTick(value: number, tickSize: number): number {
  if (!Number.isFinite(value)) throw new Error("Fib price must be finite");
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Fib tickSize must be positive and finite");
  return Math.round(value / tickSize) * tickSize;
}

export function reconstructAnchors(r1: number, p1: number, r2: number, p2: number) {
  if (![r1, p1, r2, p2].every(Number.isFinite)) throw new Error("Fib reconstruction inputs must be finite");
  if (r1 === r2) throw new Error("Hai ratio phải khác nhau");
  const delta = (p2 - p1) / (r2 - r1);
  const startPrice = p1 - r1 * delta;
  return { startPrice, endPrice: startPrice + delta };
}

export function calculateFibLevels({ startPrice, endPrice, orientation, ratios, tickSize }: {
  startPrice: number;
  endPrice: number;
  orientation: FibOrientation;
  ratios: readonly number[];
  tickSize: number;
}): FibLevel[] {
  if (![startPrice, endPrice, ...ratios].every(Number.isFinite)) throw new Error("Fib inputs must be finite");
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Fib tickSize must be positive and finite");
  return ratios.map((ratio) => {
    const rawPrice = orientation === "movement-direction"
      ? startPrice + ratio * (endPrice - startPrice)
      : endPrice + ratio * (startPrice - endPrice);
    const zeroRole = orientation === "endpoint-zero" ? "end-anchor" : "start-anchor";
    const oneRole = orientation === "endpoint-zero" ? "start-anchor" : "end-anchor";
    return {
      ratio,
      rawPrice,
      displayPrice: roundToTick(rawPrice, tickSize),
      role: ratio === 0
        ? zeroRole
        : ratio === 1
          ? oneRole
          : ratio < 0 || ratio > 1
            ? "extension"
            : "retracement",
    };
  });
}
