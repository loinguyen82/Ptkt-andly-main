import type { ConfluenceTolerance } from "./types";

export function confluenceTolerance(price: number, tickSize: number, config: ConfluenceTolerance, atr?: number): number {
  if (!Number.isFinite(price)) throw new Error("Confluence price must be finite");
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Confluence tickSize must be positive and finite");
  if (!Number.isFinite(config.tickMultiple) || config.tickMultiple < 0) throw new Error("Confluence tickMultiple must be non-negative and finite");
  if (!Number.isFinite(config.basisPoints) || config.basisPoints < 0) throw new Error("Confluence basisPoints must be non-negative and finite");
  if (config.atrMultiple !== undefined && (!Number.isFinite(config.atrMultiple) || config.atrMultiple < 0)) {
    throw new Error("Confluence atrMultiple must be non-negative and finite");
  }
  if (atr !== undefined && (!Number.isFinite(atr) || atr < 0)) throw new Error("Confluence ATR must be non-negative and finite");
  return Math.max(
    config.tickMultiple * tickSize,
    Math.abs(price) * config.basisPoints / 10_000,
    config.atrMultiple !== undefined && atr !== undefined ? config.atrMultiple * atr : 0,
  );
}
