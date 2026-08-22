import type { IchimokuAnalysisSnapshot } from "./types";
export interface SnapshotChange { readonly from: IchimokuAnalysisSnapshot | null; readonly to: IchimokuAnalysisSnapshot; readonly changes: readonly string[]; }
export function diffSnapshots(previous: IchimokuAnalysisSnapshot | null, next: IchimokuAnalysisSnapshot): SnapshotChange { const changes: string[] = []; if (!previous || previous.bias !== next.bias) changes.push(`Bias: ${previous?.bias ?? "—"} → ${next.bias}`); if (!previous || previous.regime !== next.regime) changes.push(`Regime: ${previous?.regime ?? "—"} → ${next.regime}`); if (!previous || previous.confidenceScore !== next.confidenceScore) changes.push(`Confidence: ${previous?.confidenceScore ?? "—"} → ${next.confidenceScore}`); if (!previous || previous.reactions.length !== next.reactions.length) changes.push(`Reaction events: ${next.reactions.length}`); return { from: previous, to: next, changes }; }
export class IchimokuSnapshotStore {
  private readonly snapshots = new Map<string, IchimokuAnalysisSnapshot>();
  get(key: string) { return this.snapshots.get(key); }
  publish(snapshot: IchimokuAnalysisSnapshot) {
    const key = `${snapshot.symbol}:${snapshot.timeframe}`;
    const previous = this.snapshots.get(key);
    if (previous && snapshot.candleTime < previous.candleTime) {
      throw new Error("Cannot publish an older Ichimoku snapshot over a newer one");
    }
    this.snapshots.set(key, snapshot);
    return snapshot;
  }
}
