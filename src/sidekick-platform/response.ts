import type { SidekickEvidence, SidekickStructuredResponse } from "./types";

const NUMBER_PATTERN = /(?<![A-Za-z])[-+]?\d+(?:[.,]\d+)?(?:%|[kKmMbB])?/gu;

function normalizeNumberToken(token: string): number | null {
  const clean = token.replace(/[%kKmMbB]/gu, "").replace(/,/gu, "");
  const value = Number(clean);
  if (!Number.isFinite(value)) return null;
  if (/[kK]/u.test(token)) return value * 1_000;
  if (/[mM]/u.test(token)) return value * 1_000_000;
  if (/[bB]/u.test(token)) return value * 1_000_000_000;
  return value;
}

function numericEvidence(evidence: readonly SidekickEvidence[]): number[] {
  const result: number[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) result.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  evidence.forEach((item) => visit(item.value));
  return result;
}

/**
 * Ensures a structured answer only references evidence returned by tools and
 * does not introduce ungrounded numeric claims. A caller can choose to retry
 * the LLM when `ok` is false; it must never silently accept the response.
 */
export function verifySidekickResponse(response: SidekickStructuredResponse): { ok: true } | { ok: false; reason: string } {
  const evidenceIds = new Set(response.evidence.map((item) => item.id));
  for (const section of response.sections) {
    if (section.evidenceIds?.some((id) => !evidenceIds.has(id))) return { ok: false, reason: "UNKNOWN_SECTION_EVIDENCE" };
  }
  for (const level of response.levels ?? []) {
    if (![level.low, level.high].every((value) => Number.isFinite(value) && value > 0) || level.high < level.low) {
      return { ok: false, reason: "INVALID_LEVEL" };
    }
    if (!level.evidenceIds?.length || level.evidenceIds.some((id) => !evidenceIds.has(id))) return { ok: false, reason: "UNGROUNDED_LEVEL" };
  }
  for (const action of response.actions) {
    if (!action.id || !action.requiresConfirmation || action.evidenceIds.some((id) => !evidenceIds.has(id))) return { ok: false, reason: "INVALID_ACTION_PREVIEW" };
    if (!Number.isFinite(action.expiresAt) || action.expiresAt <= Date.now()) return { ok: false, reason: "EXPIRED_ACTION_PREVIEW" };
  }
  const knownNumbers = numericEvidence(response.evidence);
  const text = [response.summary, ...response.sections.map((section) => `${section.title} ${section.content}`)].join(" ");
  for (const token of text.match(NUMBER_PATTERN) ?? []) {
    const value = normalizeNumberToken(token);
    if (value === null || !knownNumbers.some((known) => Math.abs(known - value) <= Math.max(1e-8, Math.abs(known) * 1e-6))) {
      return { ok: false, reason: "UNGROUNDED_NUMERIC_CLAIM" };
    }
  }
  return { ok: true };
}
