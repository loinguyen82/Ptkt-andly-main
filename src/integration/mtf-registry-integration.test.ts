import { describe, expect, it } from "vitest";
import { SnapshotRegistry } from "@/runtime/snapshot-registry";
import { publishConfirmedCandleSnapshot } from "@/runtime/mtf-snapshot-publisher";
import { publishConfirmedStructureSnapshot } from "@/runtime/mtf-structure-publisher";
import { AsOfMtfCoordinator } from "@/integration/mtf-coordinator";
const bars = Array.from({ length: 12 }, (_, index) => ({ openTime: index * 10, closeTime: index * 10 + 9, open: 10, high: 11 + index % 3, low: 9 - index % 2, close: 10 + index % 2, volume: 1 }));
describe("MTF registry integration", () => {
  it("publishes and resolves all confirmed candle roles", () => {
    const registry = new SnapshotRegistry();
    ["15M", "1H", "1D"].forEach((timeframe) => publishConfirmedCandleSnapshot(registry, "BTC", timeframe, bars));
    const result = new AsOfMtfCoordinator(registry, { lower: "15M", primary: "1H", higher: "1D" }).resolve("MTF_CANDLES", "BTC", bars.at(-1)!.closeTime);
    expect(result.every((item) => item.snapshot?.sourceBarCutoffTime === bars.at(-1)!.closeTime)).toBe(true);
  });

  it("truncates faster-timeframe data at the primary candle cutoff", () => {
    const registry = new SnapshotRegistry();
    const primaryCutoff = bars[8].closeTime;
    const confirmedBars = bars.map((bar) => ({ ...bar, isClosed: true }));
    publishConfirmedStructureSnapshot(registry, "BTC", "15M", confirmedBars, 0.1, primaryCutoff);
    publishConfirmedStructureSnapshot(registry, "BTC", "1H", confirmedBars.slice(0, 9), 0.1, primaryCutoff);
    publishConfirmedStructureSnapshot(registry, "BTC", "1D", confirmedBars.slice(0, 9), 0.1, primaryCutoff);

    const result = new AsOfMtfCoordinator(registry, { lower: "15M", primary: "1H", higher: "1D" }).resolve("STRUCTURE_HIERARCHY", "BTC", primaryCutoff);
    expect(result.every((item) => item.snapshot?.sourceBarCutoffTime === primaryCutoff)).toBe(true);
  });

  it("publishes protected structure snapshots per role", () => {
    const registry = new SnapshotRegistry();
    ["15M", "1H", "1D"].forEach((timeframe) => publishConfirmedStructureSnapshot(registry, "BTC", timeframe, bars, 0.1));
    const result = new AsOfMtfCoordinator(registry, { lower: "15M", primary: "1H", higher: "1D" }).resolve("STRUCTURE_HIERARCHY", "BTC", bars.at(-1)!.closeTime);
    expect(result.map((item) => item.role)).toEqual(["LOWER_TIMING", "PRIMARY_THESIS", "HIGHER_REGIME"]);
    expect(result.every((item) => item.snapshot?.sourceBarCutoffTime === bars.at(-1)!.closeTime)).toBe(true);
  });
});
