import type { EngineSnapshot, TimeframeRole } from "@/core/types";
import type { DataCoverage } from "./four-tab-snapshot-v2";
import type { MtfSnapshot } from "./mtf-coordinator";

export interface ResolvedMtfCoverage<T> {
  coverage: DataCoverage;
  lowerSnapshot: EngineSnapshot<T> | null;
  primarySnapshot: EngineSnapshot<T> | null;
  higherSnapshot: EngineSnapshot<T> | null;
}

const roleLabel: Record<TimeframeRole, string> = {
  LOWER_TIMING: "khung thấp hơn",
  PRIMARY_THESIS: "khung chính",
  HIGHER_REGIME: "khung cao hơn",
};

export function resolveMtfCoverage<T>(snapshots: readonly MtfSnapshot<T>[], primaryTimeframe: string): ResolvedMtfCoverage<T> {
  if (!primaryTimeframe.trim()) throw new Error("Primary timeframe is required for MTF coverage");
  const byRole = new Map(snapshots.map((item) => [item.role, item]));
  const primaryItem = byRole.get("PRIMARY_THESIS");
  const primarySnapshot = primaryItem?.timeframe === primaryTimeframe ? primaryItem.snapshot : null;
  const resolveContextRole = (role: "LOWER_TIMING" | "HIGHER_REGIME") => {
    const item = byRole.get(role);
    return item && item.timeframe !== primaryTimeframe ? item.snapshot : null;
  };
  const lowerSnapshot = resolveContextRole("LOWER_TIMING");
  const higherSnapshot = resolveContextRole("HIGHER_REGIME");
  const effective = new Map<TimeframeRole, EngineSnapshot<T> | null>([
    ["LOWER_TIMING", lowerSnapshot],
    ["PRIMARY_THESIS", primarySnapshot],
    ["HIGHER_REGIME", higherSnapshot],
  ]);
  const availableTimeframes = [...new Set(snapshots
    .filter((item) => effective.get(item.role))
    .map((item) => item.timeframe))];
  const missingTimeframes = snapshots
    .filter((item) => !effective.get(item.role))
    .map((item) => availableTimeframes.includes(item.timeframe) ? `${roleLabel[item.role]} ${item.timeframe}` : item.timeframe)
    .filter((timeframe, index, all) => all.indexOf(timeframe) === index);
  const sourceCutoffs = Object.fromEntries(snapshots.flatMap((item) => {
    const snapshot = effective.get(item.role);
    return snapshot ? [[item.timeframe, snapshot.sourceBarCutoffTime] as const] : [];
  }));
  const hasPrimary = primarySnapshot !== null;
  const availableContextRoles = Number(lowerSnapshot !== null) + Number(higherSnapshot !== null);
  const label: DataCoverage["label"] = !hasPrimary
    ? "THIẾU DỮ LIỆU"
    : availableContextRoles === 2
      ? "ĐẦY ĐỦ"
      : availableContextRoles === 1
        ? "KHÁ ĐẦY ĐỦ"
        : "MỘT PHẦN";

  return {
    lowerSnapshot,
    primarySnapshot,
    higherSnapshot,
    coverage: {
      availableTimeframes,
      missingTimeframes,
      sourceCutoffs,
      mtfContext: {
        lowerTiming: lowerSnapshot ? "AVAILABLE" : "MISSING",
        higherRegime: higherSnapshot ? "AVAILABLE" : "MISSING",
        counterTrend: false,
      },
      label,
    },
  };
}
