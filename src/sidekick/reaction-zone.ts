import type { SidekickReactionLevel, SidekickSide } from "./types";

export interface ReactionZoneIntent {
  kind: "REACTION_ZONE";
  preference: "STRONGEST" | "NEAREST";
  requestedSide?: SidekickSide;
  requestedTimeframe?: string;
}

export interface ReactionZoneSelectionOptions {
  preferredSide?: SidekickSide;
  preferredTimeframe?: string;
}

export interface ReactionZoneSelection {
  level: SidekickReactionLevel;
  sideBasis: "EXPLICIT_QUESTION" | "ACTIVE_SCENARIO" | "BEST_AVAILABLE";
  timeframeBasis: "EXPLICIT_QUESTION" | "ACTIVE_TIMEFRAME_TIE_BREAK" | "ALL_AVAILABLE";
}

function normalizeQuestion(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("vi-VN")
    .replace(/đ/gu, "d")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function requestedSide(question: string): SidekickSide | undefined {
  const asksLong = /\b(long|canh mua|lenh mua|ho tro|rau duoi|wick duoi|bat len|day len)\b/u.test(question);
  const asksShort = /\b(short|canh ban|lenh ban|khang cu|rau tren|wick tren|dap xuong|tu choi xuong)\b/u.test(question);
  if (asksLong === asksShort) return undefined;
  return asksLong ? "LONG" : "SHORT";
}

function requestedTimeframe(question: string): string | undefined {
  const compact = question.match(/\b(15m|30m|1h|2h|4h|6h|8h|12h|1d|1w)\b/u)?.[1];
  if (compact) return compact.toUpperCase();

  const localized = question.match(/\b(15|30)\s*(?:phut)|\b(1|2|4|6|8|12)\s*(?:gio)|\b(1)\s*(?:ngay)|\b(1)\s*(?:tuan)/u);
  if (!localized) return undefined;
  if (localized[1]) return `${localized[1]}M`;
  if (localized[2]) return `${localized[2]}H`;
  if (localized[3]) return "1D";
  return localized[4] ? "1W" : undefined;
}

/**
 * Detects questions asking the reaction engine to choose a touch/rejection
 * level. Entry, target and generic "what next" questions deliberately remain
 * outside this intent so they keep using the route engine.
 */
export function detectReactionZoneIntent(question: string): ReactionZoneIntent | null {
  const normalized = normalizeQuestion(question);
  if (!normalized) return null;

  const mentionsWick = /\b(rut rau|rau tren|rau duoi|wick|rejection|tu choi gia)\b/u.test(normalized);
  const mentionsReaction = /\b(phan ung|bat lai|bat len|dap xuong)\b/u.test(normalized);
  const mentionsTouch = /\b(cham|test)\b/u.test(normalized);
  const mentionsLevel = /\b(vung|moc|diem|duong|line)\b/u.test(normalized);
  const asksForSelection = /\b(chon|tim|nao|o dau|tot nhat|manh nhat|kha nang cao|xac suat cao)\b/u.test(normalized);
  const matched = mentionsWick
    || (mentionsReaction && (mentionsLevel || mentionsTouch || asksForSelection))
    || (mentionsTouch && mentionsLevel);
  if (!matched) return null;

  const side = requestedSide(normalized);
  const timeframe = requestedTimeframe(normalized);
  const preference = /\b(gan nhat|gan gia|ngay quanh|sat gia)\b/u.test(normalized)
    ? "NEAREST" as const
    : "STRONGEST" as const;
  return {
    kind: "REACTION_ZONE",
    preference,
    ...(side ? { requestedSide: side } : {}),
    ...(timeframe ? { requestedTimeframe: timeframe } : {}),
  };
}

function validLevel(level: SidekickReactionLevel): boolean {
  return Boolean(level.id.trim())
    && Boolean(level.timeframe.trim())
    && (level.side === "LONG" || level.side === "SHORT")
    && Number.isFinite(level.price) && level.price > 0
    && Number.isFinite(level.strengthScore) && level.strengthScore >= 0 && level.strengthScore <= 100
    && Number.isSafeInteger(level.touches) && level.touches > 0
    && Number.isSafeInteger(level.confirmedReactions) && level.confirmedReactions > 0
    && level.confirmedReactions <= level.touches
    && Number.isFinite(level.distancePercent) && level.distancePercent >= 0
    && level.isProbability === false;
}

function compareLevels(
  left: SidekickReactionLevel,
  right: SidekickReactionLevel,
  preference: ReactionZoneIntent["preference"],
  preferredTimeframe?: string,
): number {
  const preferredTimeframeDifference = preferredTimeframe
    ? Number(right.timeframe.toLocaleUpperCase("en-US") === preferredTimeframe.toLocaleUpperCase("en-US"))
      - Number(left.timeframe.toLocaleUpperCase("en-US") === preferredTimeframe.toLocaleUpperCase("en-US"))
    : 0;
  if (preference === "NEAREST") {
    return left.distancePercent - right.distancePercent
      || right.strengthScore - left.strengthScore
      || right.confirmedReactions - left.confirmedReactions
      || right.touches - left.touches
      || preferredTimeframeDifference
      || left.id.localeCompare(right.id);
  }
  return right.strengthScore - left.strengthScore
    || right.confirmedReactions - left.confirmedReactions
    || right.touches - left.touches
    || left.distancePercent - right.distancePercent
    || preferredTimeframeDifference
    || left.id.localeCompare(right.id);
}

/**
 * Selects only from reaction-engine levels. A missing requested side/timeframe
 * returns null instead of substituting the route entry zone.
 */
export function selectReactionZone(
  levels: readonly SidekickReactionLevel[] | undefined,
  intent: ReactionZoneIntent,
  options: ReactionZoneSelectionOptions = {},
): ReactionZoneSelection | null {
  const side = intent.requestedSide ?? options.preferredSide;
  const candidates = (levels ?? [])
    .filter(validLevel)
    .filter((level) => side === undefined || level.side === side)
    .filter((level) => intent.requestedTimeframe === undefined
      || level.timeframe.toLocaleUpperCase("en-US") === intent.requestedTimeframe.toLocaleUpperCase("en-US"))
    .sort((left, right) => compareLevels(left, right, intent.preference, options.preferredTimeframe));
  const level = candidates[0];
  if (!level) return null;

  return {
    level,
    sideBasis: intent.requestedSide
      ? "EXPLICIT_QUESTION"
      : options.preferredSide
        ? "ACTIVE_SCENARIO"
        : "BEST_AVAILABLE",
    timeframeBasis: intent.requestedTimeframe
      ? "EXPLICIT_QUESTION"
      : options.preferredTimeframe
        ? "ACTIVE_TIMEFRAME_TIE_BREAK"
        : "ALL_AVAILABLE",
  };
}

function formatNumber(value: number, maximumFractionDigits: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  });
}

/** A compact, user-readable fact line shared by the prompt and UI fallback. */
export function formatReactionZoneFacts(level: SidekickReactionLevel, pricePrecision?: number): string {
  const precision = Number.isInteger(pricePrecision)
    ? Math.max(0, Math.min(8, pricePrecision!))
    : Math.abs(level.price) >= 1_000
      ? 2
      : Math.abs(level.price) >= 1
        ? 4
        : 8;
  const direction = level.side === "LONG"
    ? "LONG, chờ rút râu dưới hoặc bật lên"
    : "SHORT, chờ rút râu trên hoặc bị từ chối xuống";
  const source = level.sourceKind === "TRENDLINE" ? "đường xu hướng" : "cụm phản ứng cấu trúc";
  return [
    `${direction} trên ${level.timeframe}`,
    `mốc ${formatNumber(level.price, precision)}`,
    `sức mạnh engine ${formatNumber(level.strengthScore, 1)}/100 (điểm chất lượng, không phải xác suất)`,
    `${level.touches} lần chạm`,
    `${level.confirmedReactions} phản ứng đã xác nhận`,
    `cách giá ${formatNumber(level.distancePercent, 2)}%`,
    `nguồn ${source}`,
  ].join("; ");
}
