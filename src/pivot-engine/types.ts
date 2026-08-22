export interface PivotLevels {
  p: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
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

  referencePeriodId: string;
  effectivePeriodId: string;

  referenceStartTimeMs: number;
  effectiveFromMs: number;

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

  showP: boolean;
  showR1: boolean;
  showR2: boolean;
  showR3: boolean;
  showS1: boolean;
  showS2: boolean;
  showS3: boolean;

  showPriceLabels: boolean;
  showLegendValues: boolean;

  lineWidth: 1 | 2 | 3 | 4;
  lineStyle: "solid" | "dashed" | "dotted";

  colors: {
    p: string;
    r1: string;
    r2: string;
    r3: string;
    s1: string;
    s2: string;
    s3: string;
  };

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
