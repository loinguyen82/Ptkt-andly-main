import type { DailyPivotRecord } from "@/pivot-engine";
import type { ConfluenceLevel } from "@/spidertrend-ichimoku/types";

const DAILY_PIVOT_LABELS: Readonly<Record<string, string>> = {
  p: "Mốc cân bằng",
  r1: "Kháng cự gần",
  r2: "Kháng cự tiếp theo",
  r3: "Kháng cự xa",
  s1: "Hỗ trợ gần",
  s2: "Hỗ trợ tiếp theo",
  s3: "Hỗ trợ xa",
};

/**
 * Daily Pivot remains Daily evidence even when projected onto an intraday
 * Ichimoku analysis. Keeping the source timeframe explicit prevents the
 * primary chart timeframe from being misreported as Pivot provenance.
 */
export function dailyPivotIchimokuExternalLevels(
  record: DailyPivotRecord | null | undefined,
): ConfluenceLevel[] {
  if (!record) return [];
  return Object.entries({
    p: record.p,
    r1: record.r1,
    r2: record.r2,
    r3: record.r3,
    s1: record.s1,
    s2: record.s2,
    s3: record.s3,
  }).map(([name, price]) => ({
    id: `pivot:${record.effectivePeriodId}:${name}`,
    source: "PIVOT",
    family: "GEOMETRY",
    priceMin: price,
    priceMax: price,
    strength: 1,
    timeframe: "1D",
    label: DAILY_PIVOT_LABELS[name] ?? "Mốc giá trong ngày",
  }));
}
