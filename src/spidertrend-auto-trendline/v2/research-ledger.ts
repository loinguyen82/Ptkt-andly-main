import type { EvidenceTag } from "./types.js";

export const RESEARCH_LEDGER: readonly EvidenceTag[] = [
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Legacy 2019 trend set is defined by formula-configured color.",
    source: "Official TrendSpider release note, 2019-03-06",
    profile: "LEGACY_2019",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "All is the unfiltered generated-line universe; formulas scan All/Unfiltered; Most Relevant is top 1%.",
    source: "Official Automated Trendline Detection and Formula Reference docs",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "More Lines is a loose filtered view; exact threshold is not published.",
    source: "Official Trendline Customization and Filtering docs",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "H/L Length has candle-spacing semantics and points/points2x use N and 2N windows.",
    source: "Official Automated Trendline Detection and Formula Reference docs",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Hits count high/low touches; violations count bars crossing a line; exact tolerance and crossing comparator are unpublished.",
    source: "Official Formula Reference",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Bounce variables are adjacency-based high/low touches; peaks are bounce events with prominence greater than 1.5 ATR(14).",
    source: "Official Formula Reference",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "PeakDown is triggered by a low-touch bounce, while its documented long-bar prominence compares the bar high with the adjacent bar high.",
    source: "Official TrendSpider Formula Reference",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Lines ATR dismisses distant lines from Most Relevant; exact ordering/backfill remains unpublished.",
    source: "Official Customizing Automated Technical Analysis Settings docs",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_UI_BLACK_BOX",
    claim: "Legacy 2018 proximity used distance from line to last price with ATR(14) times a resolution factor.",
    source: "Official legacy settings UI capture",
    profile: "LEGACY_2018",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "The system can detect and plot up to 2000 trendlines; exact cap stage/order is unpublished.",
    source: "Official Automated Trendline Detection docs",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Two Truth in Analysis boundaries define the analyzed price-action interval; locked analysis is a snapshot.",
    source: "Official Truth in Analysis docs",
    profile: "CURRENT_UI",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Wick uses H/L; Body uses O/C on candles; Raindrop Body maps to left/right VWAP.",
    source: "Official customization and Raindrop docs",
    profile: "UNVERSIONED_DOCS",
  },
  {
    level: "XAC_NHAN_TRUC_TIEP",
    claim: "Logarithmic display can render automatic trendlines curved.",
    source: "Official Automated Trendline Detection docs",
    profile: "CURRENT_UI",
  },
  {
    level: "CHUA_BIET",
    claim: "Exact More Lines threshold, formula merge, cross-set ownership, cap ordering, reaction-window boundaries, touch epsilon, adjacency direction, priceDev normalization, proximity backfill, and current defaults are not publicly specified.",
    source: "Research gap ledger",
    profile: "CURRENT_UI",
  },
];
