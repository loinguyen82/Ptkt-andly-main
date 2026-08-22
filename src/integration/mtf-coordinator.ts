import type { EngineSnapshot, TimeframeRole } from "@/core/types";
import { SnapshotRegistry } from "@/runtime/snapshot-registry";
export interface MtfSnapshot<T> { timeframe: string; role: TimeframeRole; snapshot: EngineSnapshot<T> | null; }
export interface MtfCoordinatorConfig { lower: string; primary: string; higher: string; }
export class AsOfMtfCoordinator {
  constructor(private readonly registry: SnapshotRegistry, private readonly config: MtfCoordinatorConfig) { if (!config.lower.trim() || !config.primary.trim() || !config.higher.trim()) throw new Error("MTF timeframe roles are required"); }
  resolve<T>(engineId: string, symbol: string, asOfCloseTime: number): readonly MtfSnapshot<T>[] { if (!engineId.trim() || !symbol.trim() || !Number.isFinite(asOfCloseTime)) throw new Error("Invalid MTF resolution request"); return [
    { timeframe: this.config.lower, role: "LOWER_TIMING", snapshot: this.registry.getLatestConfirmedSnapshot<T>(engineId, symbol, this.config.lower, asOfCloseTime) },
    { timeframe: this.config.primary, role: "PRIMARY_THESIS", snapshot: this.registry.getLatestConfirmedSnapshot<T>(engineId, symbol, this.config.primary, asOfCloseTime) },
    { timeframe: this.config.higher, role: "HIGHER_REGIME", snapshot: this.registry.getLatestConfirmedSnapshot<T>(engineId, symbol, this.config.higher, asOfCloseTime) },
  ]; }
}
