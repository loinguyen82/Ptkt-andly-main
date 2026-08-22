import type { PivotIndicatorSettings } from "./types";

// Colors chosen to read on both dark and light themes (spec §14.3):
// neutral pivot, escalating resistance (light→strong red) and
// support (light→strong green).
export const DEFAULT_PIVOT_SETTINGS: PivotIndicatorSettings = {
  enabled: true,

  showP: true,
  showR1: true,
  showR2: true,
  showR3: true,
  showS1: true,
  showS2: true,
  showS3: true,

  showPriceLabels: true,
  showLegendValues: true,

  lineWidth: 1,
  lineStyle: "dashed",

  colors: {
    p: "#facc15",
    r1: "#fca5a5",
    r2: "#f87171",
    r3: "#dc2626",
    s1: "#86efac",
    s2: "#4ade80",
    s3: "#16a34a",
  },

  referenceMode: "provider-daily",
};
