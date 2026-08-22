import { SIDEKICK_MAX_QUESTION_LENGTH } from "./config";
import type { EntryProjectionCandidate, SidekickMarketIdentity, SidekickPricePathProjection, SidekickSnapshotBundle } from "./types";
import { buildMarketIdentity, projectionZoneIds } from "./price-path";

export const sanitizeQuestion = (value: string) => Array.from(value, (character) => {
  const codePoint = character.codePointAt(0) ?? 0;
  return codePoint <= 31 || codePoint === 127 ? " " : character;
}).join("").replace(/\s+/g, " ").trim().slice(0, SIDEKICK_MAX_QUESTION_LENGTH);

export interface SidekickPromptContext {
  market: SidekickMarketIdentity;
  candidate: EntryProjectionCandidate;
  projection: SidekickPricePathProjection;
  question: string;
  allowedEvidenceIds: readonly string[];
  allowedZoneIds: readonly string[];
  allowedChartObjectIds: readonly string[];
  calibrationFingerprint: string;
  calibratedStats?: Readonly<Record<string, number>>;
}

export function buildSidekickContext(
  bundle: SidekickSnapshotBundle,
  candidate: EntryProjectionCandidate,
  projection: SidekickPricePathProjection,
  question = "",
): SidekickPromptContext {
  return {
    market: buildMarketIdentity(bundle.snapshot),
    candidate,
    projection,
    question: sanitizeQuestion(question),
    allowedEvidenceIds: [...new Set([...candidate.supportingEvidenceIds, ...candidate.contradictingEvidenceIds])],
    allowedZoneIds: projectionZoneIds(projection),
    allowedChartObjectIds: [...new Set(candidate.chartObjectIds)],
    calibrationFingerprint: bundle.calibrationFingerprint,
    calibratedStats: bundle.calibratedStats,
  };
}
