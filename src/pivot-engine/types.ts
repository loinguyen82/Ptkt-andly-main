export type PivotMethod = "classic" | "fibonacci" | "woodie" | "camarilla" | "demark";

export type PivotLevelKey = "p" | "r1" | "r2" | "r3" | "r4" | "s1" | "s2" | "s3" | "s4";

export interface PivotLevels {
  p: number;
  r1: number;
  s1: number;
  r2?: number;
  r3?: number;
  r4?: number;
  s2?: number;
  s3?: number;
  s4?: number;
}

export type AssetClass = "crypto" | "forex" | "equity" | "futures" | "other";

export interface DailyBar {
  symbol: string;
  venue?: string;
  assetClass: AssetClass;

  resolution: "D";

  periodId: string;
  startTimeMs: number;
  endTimeMs?: number;

  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;

  isComplete: boolean;

  sessionMode: "native" | "regular" | "extended";
  timezone?: string;

  adjustmentSemantics?: "raw" | "split-adjusted" | "vendor-defined";
  closeSemantics?: "last-trade" | "official-close" | "settlement" | "vendor-defined";

  dataRevision?: string;
}

export interface DailyPivotRecord extends PivotLevels {
  symbol: string;
  venue?: string;
  /** Method used to derive this record. Optional only for legacy fixtures. */
  method?: PivotMethod;

  referencePeriodId: string;
  effectivePeriodId: string;

  referenceStartTimeMs: number;
  effectiveFromMs: number;

  referenceOpen?: number;
  referenceHigh: number;
  referenceLow: number;
  referenceClose: number;

  referenceMode: "provider-daily" | "aggregated-session";
  nonCanonical: boolean;

  sessionMode: "native" | "regular" | "extended";
  timezone?: string;
  dataRevision?: string;
}

export interface PivotIndicatorSettings {
  enabled: boolean;
  method: PivotMethod;

  showP: boolean;
  showR1: boolean;
  showR2: boolean;
  showR3: boolean;
  showR4: boolean;
  showS1: boolean;
  showS2: boolean;
  showS3: boolean;
  showS4: boolean;

  showPriceLabels: boolean;
  showLegendValues: boolean;

  lineWidth: 1 | 2 | 3 | 4;
  lineStyle: "solid" | "dashed" | "dotted";

  colors: Record<PivotLevelKey, string>;

  referenceMode: "provider-daily" | "aggregated-session";
}

export type PivotQualityStatus =
  | "valid"
  | "missing-reference"
  | "incomplete-reference"
  | "non-canonical-fallback"
  | "vendor-corrected";

export interface ChartCandle {
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ProjectedPivotPoint extends PivotLevels {
  timeMs: number;
  effectivePeriodId: string;
}

export interface PivotDebugInfo {
  symbol: string;
  venue?: string;

  referencePeriodId: string | null;
  effectivePeriodId: string | null;

  referenceHigh: number | null;
  referenceLow: number | null;
  referenceClose: number | null;

  referenceMode: string;
  sessionMode: string;
  timezone?: string;

  quality: PivotQualityStatus;
}
