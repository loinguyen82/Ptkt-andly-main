import { analyzeTrendlines } from "./engine.js";
import { removeAllRelated, resolveVisibleIds, type QualityViewState } from "./view.js";
import type {
  Candle,
  RankedTrendline,
  TrendlineEngineProfile,
  TrendlineSnapshot,
  TruthWindow,
} from "./types.js";

export class TrendlineController {
  private candles: Candle[];
  private profile: TrendlineEngineProfile;
  private window: TruthWindow;
  private snapshot: TrendlineSnapshot;
  private readonly view: QualityViewState;

  public constructor(
    candles: readonly Candle[],
    window: TruthWindow,
    profile: TrendlineEngineProfile,
  ) {
    this.candles = [...candles];
    this.window = { ...window };
    this.profile = profile;
    this.snapshot = analyzeTrendlines(this.candles, this.window, this.profile);
    this.view = {
      activeQuality: "MOST_RELEVANT",
      lockedGeometryIds: new Set(),
      removedGeometryIds: new Set(),
      hiddenTrendSetKeys: new Set(),
    };
  }

  public getSnapshot(): TrendlineSnapshot {
    return this.snapshot;
  }

  public setQuality(quality: QualityViewState["activeQuality"]): void {
    this.view.activeQuality = quality;
  }

  public updateCandles(candles: readonly Candle[]): void {
    this.candles = [...candles];
    if (this.window.mode === "LIVE") {
      this.window = {
        ...this.window,
        endIndex: this.candles.length - 1,
        snapshotId: `${this.window.snapshotId}:live:${this.candles.at(-1)?.time ?? 0}`,
      };
      this.refresh();
    }
  }

  public applyProfile(profile: TrendlineEngineProfile): void {
    this.profile = profile;
    this.refresh();
  }

  public setTruthWindow(window: TruthWindow): void {
    this.window = { ...window };
    this.refresh();
  }

  public refresh(): void {
    this.snapshot = analyzeTrendlines(this.candles, this.window, this.profile);
  }

  public lock(id: string): void {
    this.ensureLine(id);
    this.view.lockedGeometryIds.add(id);
  }

  public unlock(id: string): void {
    this.view.lockedGeometryIds.delete(id);
  }

  public remove(id: string): void {
    this.ensureLine(id);
    this.view.removedGeometryIds.add(id);
  }

  public restore(id: string): void {
    this.view.removedGeometryIds.delete(id);
  }

  public removeRelated(id: string, ownership: "OWNER_ONLY" | "ALL_MEMBERSHIPS" = "OWNER_ONLY"): void {
    const line = this.ensureLine(id);
    removeAllRelated(line, this.view.hiddenTrendSetKeys, ownership);
  }

  public clearViewOverrides(): void {
    this.view.lockedGeometryIds.clear();
    this.view.removedGeometryIds.clear();
    this.view.hiddenTrendSetKeys.clear();
  }

  public visibleLines(): RankedTrendline[] {
    const ids = new Set(resolveVisibleIds(this.snapshot.lines, this.snapshot.quality, this.view));
    return this.snapshot.lines.filter(line => ids.has(line.geometry.id));
  }

  private ensureLine(id: string): RankedTrendline {
    const line = this.snapshot.lines.find(item => item.geometry.id === id);
    if (!line) throw new Error(`Unknown geometry id ${id}`);
    return line;
  }
}
