import type { EngineSnapshot } from "@/core/types";

interface RegisteredSnapshot {
  readonly symbol: string;
  readonly timeframe: string;
  readonly snapshot: EngineSnapshot<unknown>;
}

interface RegisteredSeries {
  readonly engineId: string;
  readonly symbol: string;
  readonly timeframe: string;
}

export class SnapshotRegistry {
  private readonly snapshots = new Map<string, RegisteredSnapshot>();
  private readonly seriesRecency = new Map<string, RegisteredSeries>();

  constructor(
    private readonly maxSnapshotsPerSeries = 256,
    private readonly maxSeries = 512,
  ) {
    if (!Number.isInteger(maxSnapshotsPerSeries) || maxSnapshotsPerSeries < 1) throw new Error("Invalid snapshot retention limit");
    if (!Number.isInteger(maxSeries) || maxSeries < 1) throw new Error("Invalid snapshot series retention limit");
  }

  private seriesKey(engineId: string, symbol: string, timeframe: string): string {
    return JSON.stringify([engineId, symbol, timeframe]);
  }

  private touchSeries(engineId: string, symbol: string, timeframe: string): void {
    const seriesKey = this.seriesKey(engineId, symbol, timeframe);
    this.seriesRecency.delete(seriesKey);
    this.seriesRecency.set(seriesKey, { engineId, symbol, timeframe });
    while (this.seriesRecency.size > this.maxSeries) {
      const oldestKey = this.seriesRecency.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const oldest = this.seriesRecency.get(oldestKey);
      this.seriesRecency.delete(oldestKey);
      if (!oldest) continue;
      for (const [snapshotKey, entry] of this.snapshots) {
        if (entry.snapshot.engineId === oldest.engineId
          && entry.symbol === oldest.symbol
          && entry.timeframe === oldest.timeframe) this.snapshots.delete(snapshotKey);
      }
    }
  }

  publish<T>(snapshot: EngineSnapshot<T>, symbol: string, timeframe: string): void {
    if (!snapshot.engineId.trim() || !snapshot.snapshotId.trim() || !symbol.trim() || !timeframe.trim()) throw new Error("Invalid snapshot registry identity");
    // A corrected provider candle can produce a new engine snapshot at the
    // exact same closed-bar cutoff. Publication order is the only reliable
    // freshness signal in that case: a lexical snapshot-id tie break could
    // otherwise resurrect an older calculation.
    for (const [existingKey, entry] of this.snapshots) {
      const existing = entry.snapshot;
      if (
        existing.engineId === snapshot.engineId
        && entry.symbol === symbol
        && entry.timeframe === timeframe
        && existing.sourceBarCutoffTime === snapshot.sourceBarCutoffTime
        && (existing.asOfCloseTime ?? existing.sourceBarCutoffTime)
          === (snapshot.asOfCloseTime ?? snapshot.sourceBarCutoffTime)
      ) {
        this.snapshots.delete(existingKey);
      }
    }
    const key = JSON.stringify([snapshot.engineId, symbol, timeframe, snapshot.snapshotId]);
    this.snapshots.set(key, { symbol, timeframe, snapshot });
    const series = [...this.snapshots.entries()].filter(([, entry]) => entry.snapshot.engineId === snapshot.engineId && entry.symbol === symbol && entry.timeframe === timeframe).sort(([, left], [, right]) => Number(left.snapshot.provisional) - Number(right.snapshot.provisional) || right.snapshot.sourceBarCutoffTime - left.snapshot.sourceBarCutoffTime || right.snapshot.snapshotId.localeCompare(left.snapshot.snapshotId));
    for (const [staleKey] of series.slice(this.maxSnapshotsPerSeries)) this.snapshots.delete(staleKey);
    this.touchSeries(snapshot.engineId, symbol, timeframe);
  }

  getLatestConfirmedSnapshot<T>(engineId: string, symbol: string, timeframe: string, asOfCloseTime: number): EngineSnapshot<T> | null {
    if (!Number.isFinite(asOfCloseTime)) throw new Error("Invalid snapshot cutoff");
    const candidates = [...this.snapshots.values()]
      .filter((entry) => entry.snapshot.engineId === engineId && entry.symbol === symbol && entry.timeframe === timeframe)
      .map((entry) => entry.snapshot)
      .filter((snapshot) => !snapshot.provisional
        && snapshot.sourceBarCutoffTime <= asOfCloseTime
        && (snapshot.asOfCloseTime ?? snapshot.sourceBarCutoffTime) <= asOfCloseTime)
      .map((snapshot) => snapshot as EngineSnapshot<T>)
      .sort((left, right) => right.sourceBarCutoffTime - left.sourceBarCutoffTime
        || (right.asOfCloseTime ?? right.sourceBarCutoffTime) - (left.asOfCloseTime ?? left.sourceBarCutoffTime)
        || right.snapshotId.localeCompare(left.snapshotId));
    const latest = candidates[0] ?? null;
    if (latest) this.touchSeries(engineId, symbol, timeframe);
    return latest;
  }

  invalidate(engineId: string): void {
    for (const [key, entry] of this.snapshots) if (entry.snapshot.engineId === engineId) this.snapshots.delete(key);
    for (const [key, series] of this.seriesRecency) if (series.engineId === engineId) this.seriesRecency.delete(key);
  }
}
