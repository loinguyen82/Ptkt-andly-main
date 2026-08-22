import { timeframes } from "../data/tradingData";
import type { SidekickReactionLevel } from "./types";

export const SIDEKICK_MAX_REACTION_LEVELS = 16;

const MAX_ID_LENGTH = 300;
const MAX_TIMEFRAME_LENGTH = 24;
const MAX_JAVASCRIPT_DATE_MS = 8_640_000_000_000_000;
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const VALID_TIMEFRAMES = new Set<string>(timeframes);

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value: unknown, maximumLength: number): string | null {
  if (typeof value !== "string" || CONTROL_CHARACTERS.test(value)) return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maximumLength ? normalized : null;
}

function finitePositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function nonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function positiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * Copies reaction-level input into the small, canonical contract accepted by
 * Sidekick. Unknown fields are intentionally discarded. When a live price is
 * supplied, client-provided distance is never trusted.
 */
export function normalizeSidekickReactionLevels(
  value: unknown,
  currentPrice?: number,
): readonly SidekickReactionLevel[] | null {
  if (currentPrice !== undefined && !finitePositive(currentPrice)) return null;
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > SIDEKICK_MAX_REACTION_LEVELS) return null;

  const normalized: SidekickReactionLevel[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (!record(item)) return null;
    const id = boundedText(item.id, MAX_ID_LENGTH);
    const timeframe = boundedText(item.timeframe, MAX_TIMEFRAME_LENGTH);
    const sourceObjectId = item.sourceObjectId === undefined
      ? undefined
      : boundedText(item.sourceObjectId, MAX_ID_LENGTH);
    if (!id || !timeframe || !VALID_TIMEFRAMES.has(timeframe) || ids.has(id)
      || (item.side !== "LONG" && item.side !== "SHORT")
      || !finitePositive(item.price)
      || (currentPrice !== undefined && (item.side === "LONG" ? item.price >= currentPrice : item.price <= currentPrice))
      || !finiteNonNegative(item.strengthScore) || item.strengthScore > 100
      || !positiveSafeInteger(item.touches)
      || !positiveSafeInteger(item.confirmedReactions) || item.confirmedReactions > item.touches
      || !finiteNonNegative(item.distancePercent)
      || (item.sourceKind !== "TRENDLINE" && item.sourceKind !== "STRUCTURE")
      || (item.sourceObjectId !== undefined && sourceObjectId === null)
      || !nonNegativeSafeInteger(item.asOfCloseTime) || item.asOfCloseTime > MAX_JAVASCRIPT_DATE_MS
      || item.isProbability !== false) return null;

    ids.add(id);
    normalized.push({
      id,
      timeframe,
      side: item.side,
      price: item.price,
      strengthScore: item.strengthScore,
      touches: item.touches,
      confirmedReactions: item.confirmedReactions,
      distancePercent: currentPrice === undefined
        ? item.distancePercent
        : Math.abs(item.price - currentPrice) / currentPrice * 100,
      sourceKind: item.sourceKind,
      ...(sourceObjectId ? { sourceObjectId } : {}),
      asOfCloseTime: item.asOfCloseTime,
      isProbability: false,
    });
  }
  return normalized;
}
