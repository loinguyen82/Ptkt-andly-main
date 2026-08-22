import { analyzeTrendlines } from "./engine.js";
import { SPIDERTREND_CANONICAL_V2 } from "./profile.js";
import type { Candle } from "./types.js";

const highs = [8, 10, 8, 10, 8, 10, 8, 9, 8];
const candles: Candle[] = highs.map((high, index) => ({
  time: 1_700_000_000_000 + index * 60_000,
  open: 7,
  high,
  low: 5 + (index % 2),
  close: 7,
}));

const snapshot = analyzeTrendlines(
  candles,
  { startIndex: 0, endIndex: candles.length - 1, mode: "LOCKED", snapshotId: "example-001" },
  {
    ...SPIDERTREND_CANONICAL_V2,
    reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 1 },
    gap: { ...SPIDERTREND_CANONICAL_V2.gap, islands: "IGNORE" },
    proximity: { ...SPIDERTREND_CANONICAL_V2.proximity, factor: 1000 },
  },
);

console.log(JSON.stringify({
  profile: snapshot.profileId,
  lines: snapshot.lines.length,
  all: snapshot.quality.allIds.length,
  more: snapshot.quality.moreIds.length,
  mostRelevant: snapshot.quality.mostRelevantIds.length,
  firstLine: snapshot.lines[0] ? {
    id: snapshot.lines[0].geometry.id,
    context: snapshot.lines[0].context,
    ownerTrendSetKey: snapshot.lines[0].ownerTrendSetKey,
  } : null,
}, null, 2));
