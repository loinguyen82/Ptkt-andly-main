import type { LevelCluster, ScenarioTabSnapshot } from "./four-tab-snapshot-v2";

export type SelectiveTradingPolicyMode = "LEGACY_ANALYSIS" | "SELECTIVE_V3";
export type DerivativesAlignment = "ALIGNED" | "MIXED" | "CONFLICT" | "UNAVAILABLE";

export interface SelectiveCalibrationInput {
  allowed: boolean;
  pWinLowerBound?: number;
}

export interface SelectiveTradePolicyConfig {
  mode: SelectiveTradingPolicyMode;
  minimumIndependentSources?: number;
  minimumRewardRisk?: number;
  minimumProbabilityLowerBound?: number;
  requireReactionConfirmed?: boolean;
  requireDerivatives?: boolean;
}

export interface SelectiveTradePolicyInput {
  direction: "BULLISH" | "BEARISH" | "NEUTRAL";
  routeActionable: boolean;
  checkpoint?: LevelCluster;
  targetX?: LevelCluster;
  invalidation?: LevelCluster;
  scenarioState: ScenarioTabSnapshot["state"];
  mtfContext?: {
    lowerTiming: "AVAILABLE" | "MISSING";
    higherRegime: "AVAILABLE" | "MISSING";
    counterTrend: boolean;
  };
  participationState?: string;
  volumeEnabled: boolean;
  derivatives?: {
    coveragePassed: boolean;
    alignment: DerivativesAlignment;
  };
  calibration?: SelectiveCalibrationInput;
}

export interface SelectiveTradeDecision {
  status: "ACCEPT" | "ABSTAIN";
  reasons: readonly string[];
  requiredEvidencePassed: boolean;
  calibrationPassed: boolean;
  routeQualityPassed: boolean;
  rewardRisk?: number;
}

export const DEFAULT_SELECTIVE_V3_POLICY: Readonly<Required<Omit<SelectiveTradePolicyConfig, "mode">>> = Object.freeze({
  minimumIndependentSources: 2,
  minimumRewardRisk: 1,
  minimumProbabilityLowerBound: 0.7,
  requireReactionConfirmed: true,
  requireDerivatives: true,
});

function midpoint(cluster: LevelCluster | undefined): number | undefined {
  if (!cluster) return undefined;
  const value = (cluster.zone.low + cluster.zone.high) / 2;
  return Number.isFinite(value) ? value : undefined;
}

export function routeRewardRisk(input: Pick<SelectiveTradePolicyInput, "direction" | "checkpoint" | "targetX" | "invalidation">): number | undefined {
  const entry = midpoint(input.checkpoint);
  const target = midpoint(input.targetX);
  const invalidation = midpoint(input.invalidation);
  if (entry === undefined || target === undefined || invalidation === undefined || input.direction === "NEUTRAL") return undefined;

  const reward = input.direction === "BULLISH" ? target - entry : entry - target;
  const risk = input.direction === "BULLISH" ? entry - invalidation : invalidation - entry;
  if (!Number.isFinite(reward) || !Number.isFinite(risk) || reward <= 0 || risk <= 0) return undefined;
  return reward / risk;
}

export function evaluateSelectiveTradePolicy(
  input: SelectiveTradePolicyInput,
  config: SelectiveTradePolicyConfig,
): SelectiveTradeDecision {
  if (config.mode !== "SELECTIVE_V3") {
    return {
      status: "ACCEPT",
      reasons: ["Legacy analysis policy does not apply the Selective V3 gate"],
      requiredEvidencePassed: true,
      calibrationPassed: true,
      routeQualityPassed: true,
    };
  }

  const settings = {
    ...DEFAULT_SELECTIVE_V3_POLICY,
    ...config,
  };
  const reasons: string[] = [];
  const rewardRisk = routeRewardRisk(input);

  if (!input.routeActionable || input.direction === "NEUTRAL") reasons.push("Route is not actionable");
  if (!input.mtfContext || input.mtfContext.lowerTiming !== "AVAILABLE" || input.mtfContext.higherRegime !== "AVAILABLE") {
    reasons.push("MTF confirmation is incomplete");
  } else if (input.mtfContext.counterTrend) {
    reasons.push("Route is counter-trend");
  }
  const executableStates: readonly ScenarioTabSnapshot["state"][] = settings.requireReactionConfirmed
    ? ["REACTION_CONFIRMED"]
    : ["CONFIRMED", "RETESTING", "REACTION_CONFIRMED"];
  if (!executableStates.includes(input.scenarioState)) {
    reasons.push(settings.requireReactionConfirmed ? "Reaction is not confirmed" : "Scenario is not in an executable state");
  }
  if ((input.checkpoint?.independentSourceCount ?? 0) < settings.minimumIndependentSources) {
    reasons.push("Checkpoint lacks independent confirmation");
  }
  if (input.volumeEnabled && (input.participationState === "LOW" || input.participationState === "WEAK" || input.participationState === "UNAVAILABLE")) {
    reasons.push("Participation quality is insufficient");
  }
  if (rewardRisk === undefined || rewardRisk < settings.minimumRewardRisk) {
    reasons.push("Reward/risk is below policy minimum");
  }

  const routeQualityPassed = reasons.length === 0;
  const derivativesPassed = !settings.requireDerivatives || Boolean(
    input.derivatives?.coveragePassed && input.derivatives.alignment === "ALIGNED",
  );
  if (!derivativesPassed) reasons.push("Derivatives confirmation is unavailable or not aligned");

  const lowerBound = input.calibration?.pWinLowerBound;
  const calibrationPassed = Boolean(
    input.calibration?.allowed
    && lowerBound !== undefined
    && Number.isFinite(lowerBound)
    && lowerBound >= settings.minimumProbabilityLowerBound,
  );
  if (!calibrationPassed) reasons.push("Calibrated probability lower bound is unavailable or below threshold");

  const requiredEvidencePassed = routeQualityPassed && derivativesPassed;
  return {
    status: requiredEvidencePassed && calibrationPassed ? "ACCEPT" : "ABSTAIN",
    reasons,
    requiredEvidencePassed,
    calibrationPassed,
    routeQualityPassed,
    ...(rewardRisk !== undefined ? { rewardRisk } : {}),
  };
}
