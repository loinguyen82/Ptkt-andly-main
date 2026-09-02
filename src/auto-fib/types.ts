import type { AutomatedAnalysisType } from "@/analysis-settings/automated-analysis-type";

export interface Candle {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly isClosed?: boolean;
}

export type PriceInput = "wick" | "body";
export type AnalysisType = AutomatedAnalysisType;
export type Direction = "bullish" | "bearish";
export type InputDetectionMode = "source-native" | "shared-interval-source-normalization";
export type FibOrientation = "movement-direction" | "endpoint-zero";
export type CurrentBarPolicy = "closed-bars-only" | "include-current-ohlc" | "include-current-intrabar-events";
export type EqualExtremePolicy = "keep-earliest" | "keep-latest" | "invalidate";

export interface InstrumentMeta { readonly symbol: string; readonly tickSize: number; readonly displayDecimals: number; }
export interface AutoFibProfileIdentity { readonly analysisType: AnalysisType; readonly profileVersion: string; }
export interface StructuralProfile { readonly method: "distance-separated-extremes" | "window-extremes" | "causal-running-extremes" | "hierarchical-swing-chain"; readonly candleDistance: number; readonly leftWindow?: number; readonly rightWindow?: number; readonly hierarchyLevel?: number; readonly equalExtremePolicy: EqualExtremePolicy; }
export interface StructuralPoint { readonly index: number; readonly time: number; readonly price: number; readonly kind: "high" | "low"; readonly source: PriceInput; readonly confirmedAtIndex: number; readonly profileVersion: string; }
export interface MoveInterval { readonly structuralStartIndex: number; readonly structuralEndIndex: number; readonly direction: Direction; readonly rangeStartIndex: number; readonly rangeEndIndex: number; readonly completedAtIndex: number; readonly completionPolicyId: string; }
export interface FibAnchor { readonly index: number; readonly time: number; readonly price: number; readonly kind: "high" | "low"; readonly confirmedAtIndex: number; }
export interface NormalizedMove { readonly interval: MoveInterval; readonly start: FibAnchor; readonly end: FibAnchor; readonly direction: Direction; }
export interface FibLevel { readonly ratio: number; readonly rawPrice: number; readonly displayPrice: number; readonly role: "start-anchor" | "retracement" | "end-anchor" | "extension"; }
export interface FibWickReactionOptions { readonly touchToleranceTicks?: number; readonly minimumWickFraction?: number; }
export interface FibWickReactionStat { readonly ratio: number; readonly price: number; readonly touchEpisodes: number; readonly wickRejections: number; readonly rejectionRate: number; readonly lastTouchedAt?: number; readonly lastRejectedAt?: number; }
export interface CompletionContext { readonly candles: readonly Candle[]; readonly points: readonly StructuralPoint[]; readonly candidateInterval: MoveInterval; readonly input: PriceInput; }
export interface CompletionResult { readonly completed: boolean; readonly confirmedAtIndex?: number; readonly terminalExtremeIndex?: number; readonly reason: string; readonly metrics: Readonly<Record<string, number | boolean>>; }
export interface CompletionPolicy { readonly id: string; evaluate(context: CompletionContext): CompletionResult; }
export interface AutoFibSnapshot { readonly snapshotId: string; readonly anchorVersion: number; readonly symbol: string; readonly timeframe: string; readonly profile: AutoFibProfileIdentity; readonly input: PriceInput; readonly orientation: FibOrientation; readonly direction: Direction; readonly start: FibAnchor; readonly end: FibAnchor; readonly levels: readonly FibLevel[]; readonly calculatedAt: number; readonly sourceBarCutoffIndex: number; readonly completionPolicyId: string; readonly completedAtIndex?: number; }
export interface RejectionEvent { readonly stage: "candidate" | "collapse" | "interval" | "completion" | "normalization" | "selection"; readonly reason: "too-close" | "same-side-weaker" | "equal-extreme-invalidated" | "not-completed" | "superseded-by-new-extreme" | "invalid-chronology" | "not-latest" | "outside-analysis-scope"; readonly indexes: readonly number[]; readonly details: Readonly<Record<string, unknown>>; }
export interface AutoFibDebugLedger { readonly runId: string; readonly timeframe: string; readonly evaluatedAt: number; readonly profile: AutoFibProfileIdentity; readonly structuralProfile: StructuralProfile; readonly completionPolicyId: string; readonly rawCandidates: readonly StructuralPoint[]; readonly collapsedChain: readonly StructuralPoint[]; readonly candidateIntervals: readonly MoveInterval[]; readonly completedIntervals: readonly MoveInterval[]; readonly normalizedMoves: readonly NormalizedMove[]; readonly selectedMove: NormalizedMove | null; readonly previousSnapshotId?: string; readonly anchorChanged: boolean; readonly rejectionEvents: readonly RejectionEvent[]; }
export interface EvaluateAutoFibRequest { readonly instrument: InstrumentMeta; readonly timeframe: string; readonly candles: readonly Candle[]; readonly profile: AutoFibProfileIdentity; readonly structuralProfile: StructuralProfile; readonly input: PriceInput; readonly inputDetectionMode: InputDetectionMode; readonly orientation: FibOrientation; readonly completionPolicy: CompletionPolicy; readonly currentBarPolicy: CurrentBarPolicy; readonly ratios: readonly number[]; }
export interface EvaluateAutoFibResponse { readonly snapshot: AutoFibSnapshot | null; readonly reactions?: readonly FibWickReactionStat[]; readonly debug: AutoFibDebugLedger; }
export interface AutoFibEngine { evaluate(request: EvaluateAutoFibRequest, previous?: AutoFibSnapshot | null): EvaluateAutoFibResponse; }
