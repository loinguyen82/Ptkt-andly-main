import type { EngineSnapshot } from "@/core/types";
import type { SupportResistanceHeatmapSnapshot } from "@/engines/support-resistance-heatmap";
import type { AnchoredVwapSnapshot } from "@/engines/anchored-vwap";
import type { AdapterResult } from "./existing-engine-adapters";
import type { AnalysisEvidence, RawPriceLevel } from "./four-tab-snapshot-v2";

const empty = (): AdapterResult => ({ levels: [], evidence: [], objects: [] });

export function adaptSupportResistanceHeatmap(
  snapshot: EngineSnapshot<SupportResistanceHeatmapSnapshot> | null | undefined,
): AdapterResult {
  if (!snapshot?.payload) return empty();
  const levels: RawPriceLevel[] = snapshot.payload.zones.map((zone) => ({
    id: zone.id,
    engineId: snapshot.engineId,
    snapshotId: snapshot.snapshotId,
    zone: zone.zone,
    strength: zone.score,
    independenceKey: `${snapshot.engineId}:${zone.id}`,
    label: zone.role === "SUPPORT" ? `S/R Heatmap hỗ trợ · ${zone.touchCount} chạm` : `S/R Heatmap cản · ${zone.touchCount} chạm`,
  }));
  const evidence: AnalysisEvidence[] = snapshot.payload.zones.map((zone) => ({
    id: zone.id,
    engineId: snapshot.engineId,
    engineSnapshotId: snapshot.snapshotId,
    family: "HORIZONTAL_STRUCTURE",
    direction: zone.role === "SUPPORT" ? "BULLISH" : "BEARISH",
    strength: zone.score,
    independenceKey: `${snapshot.engineId}:${zone.id}`,
    plainReason: `${zone.role === "SUPPORT" ? "Hỗ trợ" : "Kháng cự"} heatmap được xác nhận bởi ${zone.touchCount} pivot đã đóng nến`,
    priceZone: zone.zone,
  }));
  return {
    levels,
    evidence,
    objects: levels.map((item) => ({
      objectId: item.id,
      sourceEngine: snapshot.engineId,
      sourceSnapshotId: snapshot.snapshotId,
      rendererKind: "ZONE",
    })),
  };
}

export function adaptAnchoredVwap(
  snapshot: EngineSnapshot<AnchoredVwapSnapshot | null> | null | undefined,
): AdapterResult {
  const payload = snapshot?.payload;
  if (!snapshot || !payload || !Number.isFinite(payload.current)) return empty();
  const id = `avwap:${payload.anchorType}:${payload.anchorCloseTime}`;
  const level: RawPriceLevel = {
    id,
    engineId: snapshot.engineId,
    snapshotId: snapshot.snapshotId,
    zone: { low: payload.current, high: payload.current },
    strength: 0.55,
    independenceKey: `${snapshot.engineId}:${payload.anchorType}:${payload.anchorCloseTime}`,
    label: `Anchored VWAP · ${payload.anchorType}`,
  };
  const evidence: AnalysisEvidence = {
    id,
    engineId: snapshot.engineId,
    engineSnapshotId: snapshot.snapshotId,
    family: "VWAP_VALUE",
    direction: payload.distanceBps >= 0 ? "BULLISH" : "BEARISH",
    strength: Math.min(0.75, 0.45 + Math.min(0.3, Math.abs(payload.distanceBps) / 1_000)),
    independenceKey: level.independenceKey,
    plainReason: `Giá ${payload.distanceBps >= 0 ? "trên" : "dưới"} Anchored VWAP ${Math.abs(payload.distanceBps).toFixed(1)} bps`,
    priceZone: level.zone,
  };
  return {
    levels: [level],
    evidence: [evidence],
    objects: [{
      objectId: id,
      sourceEngine: snapshot.engineId,
      sourceSnapshotId: snapshot.snapshotId,
      rendererKind: "INDICATOR_COMPONENT",
    }],
  };
}
