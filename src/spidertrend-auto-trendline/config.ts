import type { EngineSettings, FormulaDefinition, SignalSettings } from "./types.js";

export const DEFAULT_FORMULAS: readonly FormulaDefinition[] = [
  { id: "PEAKS_UP", name: "Peaks Up", expression: "(peaksUp - violations) * (length / seriesLength)", trendSetId: "PEAKS", displayColor: "#22c55e", directionHint: "LOWER" },
  { id: "PEAKS_DOWN", name: "Peaks Down", expression: "(peaksDown - violations) * (length / seriesLength)", trendSetId: "PEAKS", displayColor: "#22c55e", directionHint: "UPPER" },
  { id: "BOUNCE_UP", name: "Bounce Up", expression: "(bounceUp - violations) * (length / seriesLength)", trendSetId: "BOUNCE", displayColor: "#06b6d4", directionHint: "LOWER" },
  { id: "BOUNCE_DOWN", name: "Bounce Down", expression: "(bounceDown - violations) * (length / seriesLength)", trendSetId: "BOUNCE", displayColor: "#ef4444", directionHint: "UPPER" },
  { id: "POINTS_HIGH", name: "Points High", expression: "(pointsHigh / length) * priceDev25", trendSetId: "POINTS_1X", displayColor: "#f97316", directionHint: "UPPER" },
  { id: "POINTS_LOW", name: "Points Low", expression: "(pointsLow / length) * priceDev25", trendSetId: "POINTS_1X", displayColor: "#f97316", directionHint: "LOWER" },
  { id: "POINTS_HIGH_2X", name: "Points High 2x", expression: "(pointsHigh2x / length) * priceDev25", trendSetId: "POINTS_2X", displayColor: "#a855f7", directionHint: "UPPER" },
  { id: "POINTS_LOW_2X", name: "Points Low 2x", expression: "(pointsLow2x / length) * priceDev25", trendSetId: "POINTS_2X", displayColor: "#a855f7", directionHint: "LOWER" },
  { id: "CLEAN_SPAN", name: "Clean Span", expression: "(length - violations) * (length / seriesLength)", trendSetId: "CLEAN", displayColor: "#94a3b8", directionHint: "BOTH" }
];

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  hlLength: 10,
  reactionLeftBars: 5,
  reactionRightBars: 5,
  reactionTiePolicy: "STRICT",
  pairDistancePolicy: "INDEX_DELTA_GTE_N",
  gapPolicy: "RESPECT",
  atrLength: 14,
  islandAtrFactor: 3,
  priceScaleMode: "LINEAR",
  maxAllLines: 2000,
  minimumTradeTouches: 3,
  touchTickTolerance: 0,
  pointsWindow: 10,
  peakAtrMultiplier: 1.5,
  proximityAtrFactor: 7,
  mostRelevantTopPercent: 0.01,
  mostRelevantMaxLines: 6,
  minimumScore: 0,
  // Rank the complete unfiltered universe first. Proximity may dismiss a
  // top-percent line, but production must not silently substitute a lower-
  // ranked nearby line into the Most Relevant set.
  mostRelevantSelectionPolicy: "TOP_PERCENT_THEN_PROXIMITY_NO_BACKFILL",
  minimumPerSide: 0,
  // Project-calibrated loose view. The exact vendor threshold is unpublished,
  // so callers can still explicitly select DISABLED_UNTIL_CALIBRATED.
  moreLinesPolicy: { mode: "LOOSE_GLOBAL_PERCENTILE", percentile: 0.10 },
  formulas: DEFAULT_FORMULAS
};

export const DEFAULT_SIGNAL_SETTINGS: SignalSettings = {
  minimumRiskReward: 1.5,
  stopBufferTicks: 2,
  targetAtrBand: 0.1,
  enableBounceSignals: true,
  enableBreakoutSignals: true
};
