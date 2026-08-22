import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { SidekickModelId } from "./model-catalog";

export type PriceZone = { low: number; high: number; mid: number };
export type ProjectedEntryState = "PROJECTED" | "ACTIVE" | "APPROACHING" | "TOUCHED" | "FILLED" | "BREAK_CONFIRMED" | "REACTION_FORMING" | "REACTION_CONFIRMED" | "TARGET_X_REACHED" | "TARGET_Y_REACHED" | "FAILED" | "EXPIRED" | "CANCELLED";
export type SidekickSide = "LONG" | "SHORT";
export type SidekickTask = "BEST_LONG" | "BEST_SHORT" | "PROJECT_PATH" | "NEAREST_ENTRY" | "GLOBAL_STRONGEST" | "EXPECTED_DESTINATION" | "EXPLAIN_SELECTED_ENTRY" | "ENTRY_STATUS" | "WHAT_INVALIDATES" | "CUSTOM_QUESTION";
export type SidekickDecision = "LONG" | "SHORT" | "WAIT" | "NO_VALID_SETUP";
export type DisplayStatus = "ĐIỂM_CHỜ" | "ĐANG_TIẾP_CẬN" | "ĐÃ_CHẠM" | "ĐÃ_KHỚP" | "ĐANG_HÌNH_THÀNH" | "ĐÃ_XÁC_NHẬN" | "ĐÃ_VÔ_HIỆU" | "ĐÃ_HẾT_HẠN";

export type PricePathRelation = "UNAVAILABLE" | "BEFORE_ENTRY" | "IN_ENTRY" | "AFTER_ENTRY" | "IN_TARGET" | "AFTER_TARGET" | "PAST_INVALIDATION";
export type PricePathEntryMode = "BREAK_RETEST" | "RETEST" | "AT_ZONE" | "UNAVAILABLE";
export type PricePathStatus = "WAITING" | "ENTRY_CONFIRMED" | "MANAGING" | "CONDITIONAL" | "FAILED" | "UNAVAILABLE";
export type PricePathStepProgress = "DONE" | "CURRENT" | "NEXT" | "LATER";
export type PricePathZonePlaceholder = "entryZone" | "targetX" | "targetY" | "targetZ" | "invalidationZone";

export interface SidekickPricePathStep {
  id: string;
  order: number;
  role: "ENTRY_TRIGGER" | "ENTRY_RETEST" | "ENTRY_CONFIRMATION" | "TARGET";
  interaction: "BREAK" | "RETEST" | "WAIT_REACTION" | "TARGET";
  zoneId: string;
  zone: PriceZone;
  zonePlaceholder: Exclude<PricePathZonePlaceholder, "invalidationZone">;
  title: string;
  instruction: string;
  progress: PricePathStepProgress;
}

export interface SidekickPricePathFailure {
  id: string;
  role: "FAILURE";
  interaction: "CANCEL";
  zoneId: string;
  zone: PriceZone;
  zonePlaceholder: "invalidationZone";
  title: string;
  instruction: string;
}

export interface SidekickPricePathProgress {
  completed: number;
  total: number;
  percent: number;
  currentStepId?: string;
  distanceToCurrentPercent?: number;
}

export interface SidekickRouteLifecycleState {
  routeId: string;
  revision: number;
  triggerConfirmed: boolean;
  retestObserved: boolean;
  reactionConfirmed: boolean;
  reachedTargetZoneIds: readonly string[];
  failed: boolean;
}

export interface SidekickPricePathProjection {
  projectionId: string;
  routeId: string;
  snapshotId: string;
  candidateId: string;
  stateVersion: number;
  side: SidekickSide;
  observedPrice?: number;
  relation: PricePathRelation;
  entryMode: PricePathEntryMode;
  status: PricePathStatus;
  summary: string;
  lifecycle: SidekickRouteLifecycleState;
  progress: SidekickPricePathProgress;
  steps: readonly SidekickPricePathStep[];
  failure: SidekickPricePathFailure;
  warnings: readonly string[];
}

export interface SidekickMarketIdentity {
  snapshotId: string;
  symbol: string;
  timeframe: string;
  asOfCloseTime: number;
  fingerprint: string;
}

export interface EntryProjectionCandidate {
  id: string;
  snapshotId: string;
  stateVersion: number;
  side: SidekickSide;
  state: ProjectedEntryState;
  scenarioType: "PRIMARY" | "ALTERNATIVE";
  chartTimeframe: string;
  sourceTimeframe: string;
  primarySource: { engineId: string; objectId: string; label: string };
  executableEntry: {
    displayPrice: number;
    entryZoneId: string;
    entryZone: PriceZone;
    orderIntent: "LIMIT_WAIT" | "WAIT_REJECTION" | "WAIT_CLOSED_CONFIRMATION" | "WAIT_BREAK_RETEST";
  };
  expectedDestination: { zoneId: string; zone: PriceZone; description: string };
  targets: readonly { label: "X" | "Y" | "Z"; zoneId: string; zone: PriceZone; rewardRisk: number }[];
  invalidation: { zoneId: string; zone: PriceZone; condition: string };
  confirmationCondition: string;
  setupQuality: { score: number; label: "YẾU" | "TRUNG_BÌNH" | "KHÁ" | "TỐT" | "RẤT_TỐT"; isProbability: false };
  reachability: { score: number; label: "CHƯA_CÓ_GIÁ" | "KHÓ_TIẾP_CẬN" | "CÓ_THỂ_TIẾP_CẬN" | "ĐANG_TIẾP_CẬN" | "ĐÃ_CHẠM"; distancePercent?: number; distanceAtr?: number; obstacleCount?: number };
  /** Target completion copied from the closed-candle scenario engine. Live ticks must not populate this list. */
  reachedTargetZoneIds?: readonly string[];
  supportingEvidenceIds: readonly string[];
  contradictingEvidenceIds: readonly string[];
  chartObjectIds: readonly string[];
  createdAtCloseTime: number;
  validUntilCloseTime?: number;
}

export interface SidekickAnalyzeRequest {
  snapshotId: string;
  task: SidekickTask;
  model?: SidekickModelId;
  selectedCandidateId?: string;
  userQuestion?: string;
  currentPrice?: number;
  locale: "vi-VN";
  viewport?: "MOBILE" | "DESKTOP";
  presentationMode?: "HIGHLIGHT" | "TEXT_ONLY";
  sourceBundle?: SidekickSnapshotBundle;
}

export interface SidekickModelOutput {
  schemaVersion: string;
  marketFingerprint: string;
  projectionId: string;
  snapshotId: string;
  decision: SidekickDecision;
  selectedCandidateId?: string;
  status: DisplayStatus;
  headlineTemplate: string;
  openingTemplate: string;
  scenarioLabel: string;
  scenarioExplanationTemplate: string;
  reasonItems: readonly { evidenceId: string; textTemplate: string }[];
  contradictionItems: readonly { evidenceId: string; textTemplate: string }[];
  expectedPathTemplate: string;
  pathStepItems: readonly { stepId: string; textTemplate: string }[];
  entryTemplate: string;
  confirmationTemplate: string;
  targetTemplates: readonly string[];
  invalidationTemplate: string;
  qualityTemplate: string;
  historicalStatsTemplate?: string;
  finalConclusionTemplate: string;
  referencedEvidenceIds: readonly string[];
  referencedPriceZoneIds: readonly string[];
  referencedChartObjectIds: readonly string[];
}

export interface SidekickFacts {
  candidateId?: string;
  side?: SidekickSide;
  state?: ProjectedEntryState;
  statusLabel: DisplayStatus;
  entryLabel: string;
  sourceLabel: string;
  expectedDestinationLabel: string;
  targetLabels: readonly string[];
  invalidationLabel: string;
  qualityLabel: string;
  stale: boolean;
}

export interface RenderedNarrative {
  headline: string;
  opening: string;
  scenario: string;
  reasons: readonly string[];
  contradictions: readonly string[];
  expectedPath: string;
  pathSteps: readonly string[];
  entry: string;
  confirmation: string;
  targets: readonly string[];
  invalidation: string;
  quality: string;
  historicalStats?: string;
  finalConclusion: string;
}

export type SidekickChartOperation =
  | { type: "EMPHASIZE_EXISTING"; objectId: string; label?: string }
  | { type: "TEMPORARY_REFERENCE"; objectId: string; engineId: string; label?: string }
  | { type: "FOCUS_ZONE"; zoneId: string; role: "ENTRY" | "TARGET" | "INVALIDATION" | "DESTINATION"; zone: PriceZone; label: string }
  | { type: "GUIDE_PATH"; fromZoneId: string; toZoneId: string; side: SidekickSide }
  | { type: "PROJECTED_PATH"; side: SidekickSide; points: readonly { zoneId: string; zone: PriceZone }[] }
  | { type: "CLEAR_SIDEKICK_SCOPE" };

export interface SidekickAnalyzeResponse {
  requestId: string;
  snapshotId: string;
  marketFingerprint: string;
  projectionId?: string;
  model: SidekickModelId;
  status: "SUCCESS" | "FALLBACK" | "STALE" | "NO_VALID_SETUP" | "ERROR";
  facts: SidekickFacts;
  renderedNarrative?: RenderedNarrative;
  machineOutput?: SidekickModelOutput;
  pricePath?: SidekickPricePathProjection;
  chartOperations: readonly SidekickChartOperation[];
  usage?: { inputTokens?: number; outputTokens?: number };
  warnings: readonly string[];
}

export interface SidekickReactionLevel {
  id: string;
  timeframe: string;
  side: SidekickSide;
  price: number;
  strengthScore: number;
  touches: number;
  confirmedReactions: number;
  distancePercent: number;
  sourceKind: "TRENDLINE" | "STRUCTURE";
  sourceObjectId?: string;
  asOfCloseTime: number;
  isProbability: false;
}

export interface SidekickSnapshotBundle {
  snapshot: FourTabAnalysisSnapshot;
  candidates: readonly EntryProjectionCandidate[];
  reactionLevels?: readonly SidekickReactionLevel[];
  calibrationFingerprint: string;
  calibratedStats?: Readonly<Record<string, number>>;
  visibleChartObjectIds?: ReadonlySet<string>;
}

export interface SnapshotRepository {
  getBundle(snapshotId: string): Promise<SidekickSnapshotBundle | null>;
  isCurrent(snapshotId: string, candidateId: string, stateVersion: number): Promise<boolean>;
}

export interface SidekickProvider {
  model: SidekickModelId;
  complete(system: string, prompt: string, signal?: AbortSignal): Promise<unknown>;
}

export const toPriceZone = (zone: { low: number; high: number }): PriceZone => {
  const low = Math.min(zone.low, zone.high);
  const high = Math.max(zone.low, zone.high);
  return { low, high, mid: (low + high) / 2 };
};
