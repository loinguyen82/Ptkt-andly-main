import { LineStyle, type IPriceLine, type ISeriesApi } from "lightweight-charts";
import type { RendererPresentationHandle } from "@/presentation/renderer-presentation-bridge";
import type { AutoFibSnapshot } from "./types";

export interface AutoFibChartAdapter { update(snapshot: AutoFibSnapshot | null, visibleRatios?: readonly number[]): void; presentationHandles(): ReadonlyMap<string, RendererPresentationHandle>; destroy(): void; }

export function createAutoFibChartAdapter(series: ISeriesApi<"Candlestick">): AutoFibChartAdapter {
  const lines = new Map<number, IPriceLine>();
  const handles = new Map<string, RendererPresentationHandle>();
  const remove = (ratio: number) => { const line = lines.get(ratio); if (line) series.removePriceLine(line); lines.delete(ratio); };
  return {
    update(snapshot, visibleRatios) {
      handles.clear();
      if (!snapshot) {
        for (const ratio of [...lines.keys()]) remove(ratio);
        return;
      }
      const snapshotRatios = new Set(snapshot.levels.map((level) => level.ratio));
      const allowed = new Set((visibleRatios ?? [...snapshotRatios]).filter((ratio) => snapshotRatios.has(ratio)));
      for (const ratio of [...lines.keys()]) if (!allowed.has(ratio)) remove(ratio);
      for (const level of snapshot.levels) {
        if (!allowed.has(level.ratio)) continue;
        const options = { price: level.rawPrice, color: "#a78bfa", lineWidth: 1 as const, lineStyle: LineStyle.Dashed, lineVisible: true, axisLabelVisible: true, title: `Mốc nhịp giá ${(level.ratio * 100).toFixed(1)}%` };
        const existing = lines.get(level.ratio);
        const line = existing ?? series.createPriceLine(options);
        if (existing) existing.applyOptions(options);
        else lines.set(level.ratio, line);
        handles.set(`fib:${snapshot.timeframe}:${snapshot.snapshotId}:${level.ratio}`, {
          emphasize: () => line.applyOptions({ color: "#e9d5ff", lineWidth: 3 }),
          dim: () => line.applyOptions({ color: "#4c3b63", lineWidth: 1 }),
          reset: () => line.applyOptions(options),
        });
      }
    },
    presentationHandles() { return new Map(handles); },
    destroy() { handles.clear(); for (const ratio of [...lines.keys()]) remove(ratio); },
  };
}
