import type { EngineSnapshot } from "@/core/types";
import { fingerprint } from "@/core/fingerprint";
import type { AutoFibSnapshot } from "@/auto-fib";
import type { DailyPivotRecord } from "@/pivot-engine";
import type { EngineOutput } from "@/spidertrend-auto-trendline";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku";
import type { AnalysisEvidence, RawPriceLevel } from "./four-tab-snapshot-v2";

export interface ChartObjectReference { objectId: string; sourceEngine: string; sourceSnapshotId: string; rendererKind: "LINE" | "LEVEL" | "ZONE" | "EVENT" | "INDICATOR_COMPONENT"; }
export interface AdapterResult { evidence: readonly AnalysisEvidence[]; levels: readonly RawPriceLevel[]; objects: readonly ChartObjectReference[]; }
const level = (id: string, engineId: string, snapshotId: string, price: number, label: string, strength = 0.5, independenceKey = `${engineId}:${id}`): RawPriceLevel => ({ id, engineId, snapshotId, zone: { low: price, high: price }, strength, independenceKey, label });
const zoneLevel = (id: string, engineId: string, snapshotId: string, low: number, high: number, label: string, strength = 0.5, independenceKey = `${engineId}:${id}`): RawPriceLevel => ({ id, engineId, snapshotId, zone: { low: Math.min(low, high), high: Math.max(low, high) }, strength, independenceKey, label });
const evidenceIndependenceKey = (item: RawPriceLevel): string => `${item.engineId}:${item.id}`;

export function ichimokuSnapshotIdentity(snapshot: IchimokuAnalysisSnapshot): string {
  const { generatedAt: _generatedAt, ...effectiveSnapshot } = snapshot;
  return `ichimoku:${fingerprint(effectiveSnapshot)}`;
}

export function adaptTrendline(output: EngineOutput | null | undefined): AdapterResult {
  if (!output) return { evidence: [], levels: [], objects: [] };
  const projected = output.mostRelevantLines.filter((line) => line.features.tradeEligible).map((line) => {
    const last = line.geometry.scaleMode === "LINEAR" ? line.geometry.slope * Math.max(0, output.diagnostics.candleCount - 1) + line.geometry.intercept : Math.exp(line.geometry.slope * Math.max(0, output.diagnostics.candleCount - 1) + line.geometry.intercept);
    if (!Number.isFinite(last)) return null;
    const rawScore = line.score?.totalScore; const strength = Number.isFinite(rawScore) ? Math.max(0, Math.min(1, rawScore! / 100)) : 0.5;
    return { line, level: level(`trendline:${output.timeframe}:${line.id}`, "AUTO_TRENDLINE", output.snapshotId, last, line.geometry.side === "LOWER" ? "Trendline hỗ trợ" : "Trendline cản", strength) };
  }).filter((item): item is NonNullable<typeof item> => item !== null);
  const levels = projected.map((item) => item.level);
  return { levels, objects: projected.map(({ line }) => ({ objectId: `trendline:${output.timeframe}:${line.id}`, sourceEngine: "AUTO_TRENDLINE", sourceSnapshotId: output.snapshotId, rendererKind: "LINE" })), evidence: projected.map(({ line, level: item }) => ({ id: item.id, engineId: "AUTO_TRENDLINE", engineSnapshotId: output.snapshotId, family: "TREND_GEOMETRY", direction: line.geometry.side === "LOWER" ? "BULLISH" : "BEARISH", strength: item.strength, independenceKey: evidenceIndependenceKey(item), plainReason: item.label, priceZone: item.zone })) };
}
export function adaptFib(snapshot: AutoFibSnapshot | null | undefined): AdapterResult {
  if (!snapshot) return { levels: [], evidence: [], objects: [] };
  // Every level is derived from the same completed A/B move. They remain
  // separate price levels, but must count as one provenance source if several
  // ratios land inside the same confluence cluster.
  const moveIndependenceKey = `AUTO_FIB:${snapshot.timeframe}:${snapshot.snapshotId}:move`;
  const levels = snapshot.levels.filter((item) => Number.isFinite(item.displayPrice) && Number.isFinite(item.ratio)).map((item) => level(`fib:${snapshot.timeframe}:${snapshot.snapshotId}:${item.ratio}`, "AUTO_FIB", snapshot.snapshotId, item.displayPrice, `Fib ${item.ratio}`, item.role === "extension" ? 0.7 : 0.55, moveIndependenceKey));
  return { levels, objects: levels.map((item) => ({ objectId: item.id, sourceEngine: "AUTO_FIB", sourceSnapshotId: snapshot.snapshotId, rendererKind: "LEVEL" })), evidence: levels.map((item) => ({ id: item.id, engineId: "AUTO_FIB", engineSnapshotId: snapshot.snapshotId, family: "FIBONACCI", direction: snapshot.direction === "bullish" ? "BULLISH" : "BEARISH", strength: item.strength, independenceKey: evidenceIndependenceKey(item), plainReason: item.label, priceZone: item.zone })) };
}
export function adaptPivot(record: DailyPivotRecord | null | undefined, snapshotId = "pivot-current"): AdapterResult {
  if (!record) return { levels: [], evidence: [], objects: [] };
  const entries = Object.entries({ p: record.p, r1: record.r1, r2: record.r2, r3: record.r3, s1: record.s1, s2: record.s2, s3: record.s3 });
  const periodIndependenceKey = `PIVOT:${record.effectivePeriodId}:classic`;
  const levels = entries.filter((entry): entry is [string, number] => Number.isFinite(entry[1])).map(([name, price]) => level(`pivot:${record.effectivePeriodId}:${name}`, "PIVOT", snapshotId, price, `Pivot ${name.toUpperCase()}`, name.startsWith("r") ? 0.55 : 0.6, periodIndependenceKey));
  return { levels, objects: levels.map((item) => ({ objectId: item.id, sourceEngine: "PIVOT", sourceSnapshotId: snapshotId, rendererKind: "LEVEL" })), evidence: levels.map((item) => ({ id: item.id, engineId: "PIVOT", engineSnapshotId: snapshotId, family: "PIVOT", direction: "NEUTRAL", strength: item.strength, independenceKey: evidenceIndependenceKey(item), plainReason: item.label, priceZone: item.zone })) };
}
export function adaptIchimoku(snapshot: IchimokuAnalysisSnapshot | null | undefined): AdapterResult {
  if (!snapshot) return { levels: [], evidence: [], objects: [] };
  const values = [{ name: "Tenkan", value: snapshot.ichimoku.tenkanRaw.at(-1) }, { name: "Kijun", value: snapshot.ichimoku.kijunRaw.at(-1) }].filter((item): item is { name: string; value: number } => Number.isFinite(item.value));
  const snapshotId = ichimokuSnapshotIdentity(snapshot);
  // Tenkan, Kijun and the current Kumo are components of one Ichimoku state,
  // not three independent analytical sources.
  const regimeIndependenceKey = `ICHIMOKU:${snapshot.timeframe}:${snapshotId}:regime`;
  const pointLevels = values.map((item) => level(`ichimoku:${snapshot.timeframe}:${item.name}`, "ICHIMOKU", snapshotId, item.value, item.name, 0.5, regimeIndependenceKey));
  const cloudLower = snapshot.ichimoku.currentCloudLower.at(-1);
  const cloudUpper = snapshot.ichimoku.currentCloudUpper.at(-1);
  const cloudLevel = Number.isFinite(cloudLower) && Number.isFinite(cloudUpper)
    ? zoneLevel(`ichimoku:${snapshot.timeframe}:KumoCurrent`, "ICHIMOKU", snapshotId, cloudLower!, cloudUpper!, "Kumo hiện tại", 0.5, regimeIndependenceKey)
    : undefined;
  const levels = cloudLevel ? [...pointLevels, cloudLevel] : pointLevels;
  return {
    levels,
    objects: levels.map((item) => ({
      objectId: item.id,
      sourceEngine: "ICHIMOKU",
      sourceSnapshotId: snapshotId,
      rendererKind: item.id.endsWith(":KumoCurrent") ? "ZONE" : "INDICATOR_COMPONENT",
    })),
    evidence: levels.map((item) => ({
      id: item.id,
      engineId: "ICHIMOKU",
      engineSnapshotId: snapshotId,
      family: "ICHIMOKU_REGIME",
      direction: snapshot.bias,
      strength: item.strength,
      independenceKey: evidenceIndependenceKey(item),
      plainReason: item.label,
      priceZone: item.zone,
    })),
  };
}
