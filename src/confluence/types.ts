import type { AutoFibSnapshot } from "@/auto-fib";

export type FibConfluenceSource = "pivot" | "support-resistance" | "ichimoku" | "trendline" | "channel" | "supply-demand" | "market-target" | "pending-order" | "bank-level" | "previous-high-low" | "other-timeframe-fib";
export interface FibConfluenceEvidence { readonly source: FibConfluenceSource; readonly sourceTimeframe?: string; readonly sourcePrice: number; readonly absoluteDistance: number; readonly normalizedDistance: number; readonly strength: number; readonly referenceId?: string; }
export interface ConfluenceTolerance { readonly tickMultiple: number; readonly basisPoints: number; readonly atrMultiple?: number; }
export interface FibConfluenceConfig { readonly minimumScore: number; readonly minimumFamilies: number; readonly diversityWeight: number; readonly sourceWeights: Readonly<Record<FibConfluenceSource, number>>; readonly tolerance: ConfluenceTolerance; }
export interface FibConfluenceResult { readonly qualified: boolean; readonly score: number; readonly evidence: readonly FibConfluenceEvidence[]; }
export interface FibConfluenceEvaluation { readonly evaluationId: string; readonly anchorSnapshotId: string; readonly evaluatedAt: number; readonly sourceBarCutoffIndex: number; readonly resultByRatio: Readonly<Record<string, FibConfluenceResult>>; readonly visibleRatios: readonly number[]; }
export interface ConfluenceSourceLevel { readonly source: FibConfluenceSource; readonly price: number; readonly strength: number; readonly timeframe?: string; readonly referenceId?: string; }
export interface FibConfluenceEngine { evaluate(snapshot: AutoFibSnapshot, sources: readonly ConfluenceSourceLevel[], config: FibConfluenceConfig, tickSize: number, atr?: number): FibConfluenceEvaluation; }
