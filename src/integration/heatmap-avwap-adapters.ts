import type { EngineSnapshot } from "@/core/types";
import type { SupportResistanceHeatmapSnapshot } from "@/engines/support-resistance-heatmap";
import type { AnchoredVwapSnapshot } from "@/engines/anchored-vwap";
import type { AnchoredVolumeProfileSnapshot } from "@/engines/anchored-volume-profile";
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

export function adaptAnchoredVolumeProfile(
  snapshot: EngineSnapshot<AnchoredVolumeProfileSnapshot | null> | null | undefined,
): AdapterResult {
  const payload = snapshot?.payload;
  if (!snapshot || !payload || payload.source === "UNAVAILABLE") return empty();
  const prefix = `avp:${payload.anchorType}:${payload.anchorCloseTime}`;
  const independenceKey = `${snapshot.engineId}:${payload.anchorType}:${payload.anchorCloseTime}`;
  const levels: RawPriceLevel[] = [];
  const evidence: AnalysisEvidence[] = [];

  const addLevel = (id: string, zone: { low: number; high: number }, strength: number, label: string) => {
    const level: RawPriceLevel = {
      id,
      engineId: snapshot.engineId,
      snapshotId: snapshot.snapshotId,
      zone,
      strength,
      independenceKey,
      label,
    };
    levels.push(level);
    evidence.push({
      id,
      engineId: snapshot.engineId,
      engineSnapshotId: snapshot.snapshotId,
      family: "VOLUME_ACCEPTANCE",
      direction: "NEUTRAL",
      strength,
      independenceKey,
      plainReason: label,
      priceZone: zone,
    });
  };

  if (payload.poc !== null && Number.isFinite(payload.poc)) {
    addLevel(`${prefix}:poc`, { low: payload.poc, high: payload.poc }, 0.7, `Anchored Volume POC · ${payload.anchorType}`);
  }
  if (payload.valueArea) {
    addLevel(`${prefix}:value-area`, payload.valueArea, 0.6, `Anchored Value Area · ${payload.anchorType}`);
  }
  for (const [index, node] of payload.nodes.entries()) {
    if (node.type !== "HVN") continue;
    addLevel(`${prefix}:hvn:${index}`, node.zone, Math.max(0.45, node.strength), `Anchored HVN · ${payload.anchorType}`);
  }

  const objects = [
    ...(payload.poc !== null && Number.isFinite(payload.poc) ? [{
      objectId: `${prefix}:poc`,
      sourceEngine: snapshot.engineId,
      sourceSnapshotId: snapshot.snapshotId,
      rendererKind: "LEVEL" as const,
    }] : []),
    ...(payload.valueArea ? [{
      objectId: `${prefix}:value-area`,
      sourceEngine: snapshot.engineId,
      sourceSnapshotId: snapshot.snapshotId,
      rendererKind: "ZONE" as const,
    }] : []),
    ...payload.nodes.map((node, index) => ({
      objectId: `${prefix}:${node.type.toLowerCase()}:${index}`,
      sourceEngine: snapshot.engineId,
      sourceSnapshotId: snapshot.snapshotId,
      rendererKind: "ZONE" as const,
    })),
  ];

  return { levels, evidence, objects };
}