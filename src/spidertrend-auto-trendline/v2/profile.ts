import type { TrendlineEngineProfile } from "./types.js";

export const SPIDERTREND_CANONICAL_V2: TrendlineEngineProfile = {
  id: "spidertrend-canonical-v2.0",
  era: "SPIDERTREND_CANONICAL_V2",
  strictEvidenceMode: false,
  unknownPolicy: "USE_CANONICAL_CHOICE",

  chartType: "CANDLE",
  drawingInput: "WICK",

  atr: { period: 14, method: "WILDER" },

  reaction: {
    hlLength: 10,
    detector: "CENTERED_STRICT_EXTREMA",
    pairSpacingComparator: "GTE",
    requirePoint2xSubset: true,
  },

  geometry: {
    evaluationStart: "ANCHOR_A",
    evaluationEnd: "TRUTH_END",
    dedupePriceEpsilon: 1e-10,
  },

  gap: {
    islands: "RESPECT",
    detector: "TRUE_GAP_GT_ATR_FACTOR",
    atrFactor: 3,
  },

  touch: {
    comparator: "EXACT",
    epsilon: 0,
  },

  confirmation: {
    minimumDistinctPoints: 3,
    includeAnchors: true,
  },

  bounce: {
    adjacency: "BOTH_NEIGHBORS_NON_TOUCH",
  },

  peaks: {
    atrPeriod: 14,
    atrFactor: 1.5,
    adjacentProminence: "MIN_BOTH",
    // TrendSpider's current Formula Reference explicitly defines peaksDown
    // prominence using the bar HIGH versus the adjacent bar HIGH, even though
    // the triggering bounceDown itself is a LOW touch.
    peakDownSource: "HIGH_VS_HIGH",
  },

  violations: {
    rule: "CLOSE_CROSS_NEXT_CONFIRM",
    equalityIsViolation: false,
  },

  candidateCap: {
    maxLines: 2000,
    stage: "POST_GEOMETRY_DEDUPE_PRE_SCORE",
    overflowOrder: "RECENT_SECOND_ANCHOR_THEN_LONGER",
  },

  formulas: [
    {
      id: "canonical-relevance",
      title: "Length + points + bounces - violations - deviation",
      expression: "length + 10*points + 20*points2x + 5*(bounceUp+bounceDown) + 10*(peaksUp+peaksDown) - 25*violations - 100*priceDev50",
      configuredColor: "#42a5f5",
      enabled: true,
    },
  ],

  ranking: {
    merge: "PER_FORMULA_PERCENTILE_UNION",
    dedupeWithinTrendSet: true,
    crossSetOwner: "BEST_PERCENTILE_THEN_FORMULA_ORDER",
  },

  quality: {
    // Project choice. TrendSpider's exact More threshold is unpublished.
    moreFraction: 0.10,
    mostRelevantFraction: 0.01,
    rounding: "CEIL_MIN_ONE",
  },

  proximity: {
    scope: "MOST_RELEVANT_ONLY",
    reference: "TRUTH_END_CLOSE",
    atrPeriod: 14,
    factor: 7,
    ordering: "AFTER_QUALITY",
    backfill: "NO_BACKFILL",
  },

  rendering: {
    canonicalYDomain: "RAW_PRICE",
    logMode: "PROJECT_RAW_PRICE_TO_LOG",
  },
};

export const LEGACY_2018_ENHANCED_CAPTURE: TrendlineEngineProfile = {
  ...SPIDERTREND_CANONICAL_V2,
  id: "legacy-2018-enhanced-capture-not-factory-default",
  era: "LEGACY_2018",
  reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 10 },
  gap: { ...SPIDERTREND_CANONICAL_V2.gap, atrFactor: 3 },
  proximity: { ...SPIDERTREND_CANONICAL_V2.proximity, factor: 7 },
};

export const TRENDSPIDER_EXACT_UNRESOLVED_FIELDS = [
  "reaction.detector window orientation and tie handling",
  "touch tolerance/comparator",
  "bounce adjacent-bar direction",
  "violation crossing comparator",
  "formula merge and cross-set ownership",
  "More Lines threshold",
  "candidate-cap ordering/stage",
  "priceDev percentage normalization and interval",
  "proximity ordering and backfill",
  "current resolution defaults",
] as const;

export function assertEvidenceStrictRunnable(profile: TrendlineEngineProfile): void {
  if (!profile.strictEvidenceMode) return;
  throw new Error(
    `TrendSpider exact mode cannot run without black-box-resolved policies: ${TRENDSPIDER_EXACT_UNRESOLVED_FIELDS.join("; ")}`,
  );
}
