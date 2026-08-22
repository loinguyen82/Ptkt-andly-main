import { describe, expect, it } from "vitest";
import { AsOfMtfCoordinator } from "@/integration/mtf-coordinator";
import { buildSnapshot } from "@/core/fingerprint";
import { SnapshotRegistry } from "@/runtime/snapshot-registry";
import type { Candle } from "@/core/types";
const candle: Candle = { openTime: 1, closeTime: 2, open: 1, high: 2, low: 1, close: 2, volume: 1, closed: true };
describe("as-of MTF", () => { it("uses confirmed snapshot at or before cutoff", () => { const registry = new SnapshotRegistry(); const snapshot = buildSnapshot({ engineId: "E", engineVersion: "1", candles: [candle], asOfCloseTime: 2, config: {}, payload: 1 }); registry.publish(snapshot, "BTC", "4H"); const result = new AsOfMtfCoordinator(registry, { lower: "1H", primary: "4H", higher: "1D" }).resolve<number>("E", "BTC", 2); expect(result.find((item) => item.role === "PRIMARY_THESIS")?.snapshot?.payload).toBe(1); expect(result.find((item) => item.role === "HIGHER_REGIME")?.snapshot).toBeNull(); }); });
