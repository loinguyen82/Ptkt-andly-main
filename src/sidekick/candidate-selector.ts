import type { EntryProjectionCandidate, ProjectedEntryState, SidekickTask } from "./types";
import { SIDEKICK_SELECTION_WEIGHTS as weights } from "./config";

const terminalStates = new Set<ProjectedEntryState>(["FAILED", "EXPIRED", "CANCELLED"]);
const stateStrength: Partial<Record<ProjectedEntryState, number>> = {
  PROJECTED: 0.1,
  ACTIVE: 0.4,
  APPROACHING: 0.5,
  TOUCHED: 0.65,
  FILLED: 0.75,
  BREAK_CONFIRMED: 0.8,
  REACTION_FORMING: 0.85,
  REACTION_CONFIRMED: 1,
  TARGET_X_REACHED: 0.4,
  TARGET_Y_REACHED: 0.3,
};

const riskRewardStrength = (candidate: EntryProjectionCandidate) => Math.min(1, Math.max(0, ...candidate.targets.map((target) => target.rewardRisk)) / 4);
const validPrice = (value: number) => Number.isFinite(value) && value > 0;
const distanceFraction = (candidate: EntryProjectionCandidate, currentPrice: number) => validPrice(currentPrice)
  ? Math.abs(candidate.executableEntry.displayPrice - currentPrice) / currentPrice
  : Number.POSITIVE_INFINITY;

function reachedTargetIds(candidate: EntryProjectionCandidate): ReadonlySet<string> {
  if (candidate.reachedTargetZoneIds) return new Set(candidate.reachedTargetZoneIds);
  if (candidate.state === "TARGET_Y_REACHED") return new Set(candidate.targets.slice(0, 2).map((target) => target.zoneId));
  if (candidate.state === "TARGET_X_REACHED") return new Set(candidate.targets.slice(0, 1).map((target) => target.zoneId));
  return new Set();
}

function isTerminal(candidate: EntryProjectionCandidate): boolean {
  if (terminalStates.has(candidate.state)) return true;
  const reached = reachedTargetIds(candidate);
  return candidate.targets.length > 0 && candidate.targets.every((target) => reached.has(target.zoneId));
}

function liveReachabilityScore(candidate: EntryProjectionCandidate, currentPrice: number): number {
  if (!validPrice(currentPrice)) return 0;
  const distancePercent = distanceFraction(candidate, currentPrice) * 100;
  const obstacleCount = Number.isInteger(candidate.reachability.obstacleCount) && candidate.reachability.obstacleCount! > 0
    ? candidate.reachability.obstacleCount!
    : 0;
  return Math.round(Math.max(0, Math.min(100, 100 - distancePercent * 12 - obstacleCount * 12)));
}

export const candidateScore = (candidate: EntryProjectionCandidate, currentPrice: number) => {
  const quality = Math.min(100, Math.max(0, candidate.setupQuality.score));
  const reachability = liveReachabilityScore(candidate, currentPrice);
  const state = (stateStrength[candidate.state] ?? 0) * 100;
  const riskReward = riskRewardStrength(candidate) * 100;
  const distancePercent = Math.min(100, distanceFraction(candidate, currentPrice) * 100);
  return quality * weights.quality
    + reachability * weights.reachability
    + state * weights.state
    + riskReward * weights.riskReward
    - distancePercent * weights.distancePenalty
    - candidate.contradictingEvidenceIds.length * weights.contradictionPenalty;
};

export function selectCandidate(
  candidates: readonly EntryProjectionCandidate[],
  task: SidekickTask,
  currentPrice: number,
  selectedCandidateId?: string,
) {
  if (!validPrice(currentPrice)) return null;
  const active = candidates.filter((candidate) => !isTerminal(candidate));
  const taskSelectsByRank = task === "BEST_LONG" || task === "BEST_SHORT" || task === "NEAREST_ENTRY" || task === "GLOBAL_STRONGEST";
  if (selectedCandidateId && !taskSelectsByRank) return active.find((candidate) => candidate.id === selectedCandidateId) ?? null;
  const reachable = active.filter((candidate) => distanceFraction(candidate, currentPrice) * 100 <= 5);
  const available = reachable.length > 0 ? reachable : active;
  const sided = task === "BEST_LONG"
    ? available.filter((candidate) => candidate.side === "LONG")
    : task === "BEST_SHORT"
      ? available.filter((candidate) => candidate.side === "SHORT")
      : available;

  return [...sided].sort((left, right) => {
    if (task === "NEAREST_ENTRY") return distanceFraction(left, currentPrice) - distanceFraction(right, currentPrice) || left.id.localeCompare(right.id);
    if (task === "GLOBAL_STRONGEST") {
      return (right.setupQuality.score + riskRewardStrength(right) * 100) - (left.setupQuality.score + riskRewardStrength(left) * 100) || left.id.localeCompare(right.id);
    }
    return candidateScore(right, currentPrice) - candidateScore(left, currentPrice) || left.id.localeCompare(right.id);
  })[0] ?? null;
}
