import { z } from "zod";
import type { SidekickModelOutput } from "./types";
import type { SidekickPromptContext } from "./context-builder";
import { allowedTemplatePlaceholders, buildFacts } from "./rendering";
import { deterministicDecision, projectionZoneIds } from "./price-path";

const id = z.string().min(1).max(200);
const ids = z.array(id).max(40);
const template = z.string().min(1).max(2_000);
const evidenceItem = z.object({ evidenceId: id, textTemplate: template }).strict();

const schema = z.object({
  schemaVersion: z.literal("5"),
  marketFingerprint: id,
  projectionId: id,
  snapshotId: id,
  decision: z.enum(["LONG", "SHORT", "WAIT", "NO_VALID_SETUP"]),
  selectedCandidateId: id,
  status: z.enum(["ĐIỂM_CHỜ", "ĐANG_TIẾP_CẬN", "ĐÃ_CHẠM", "ĐÃ_KHỚP", "ĐANG_HÌNH_THÀNH", "ĐÃ_XÁC_NHẬN", "ĐÃ_VÔ_HIỆU", "ĐÃ_HẾT_HẠN"]),
  headlineTemplate: template,
  openingTemplate: template,
  scenarioLabel: z.string().min(1).max(200),
  scenarioExplanationTemplate: template,
  reasonItems: z.array(evidenceItem).max(12),
  contradictionItems: z.array(evidenceItem).max(12),
  expectedPathTemplate: template,
  pathStepItems: z.array(z.object({ stepId: id, textTemplate: template }).strict()).max(12),
  entryTemplate: template,
  confirmationTemplate: template,
  targetTemplates: z.array(template).max(3),
  invalidationTemplate: template,
  qualityTemplate: template,
  historicalStatsTemplate: template.optional(),
  finalConclusionTemplate: template,
  referencedEvidenceIds: ids,
  referencedPriceZoneIds: ids,
  referencedChartObjectIds: ids,
}).strict();

const bannedClaim = /chắc chắn|đảm bảo|không thể sai|100%|giá sẽ|xác suất|tỷ lệ|phần trăm|win rate|odds|chắc kèo|cam kết|không thể thua/i;
// Reject any Unicode digit outside a supplied placeholder. This also covers
// scientific notation, localized digits and formatting variants such as 1 000.
const numericLiteral = /\p{N}/u;
const placeholderPattern = /\{\{([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)?)\}\}/g;

export function validateGroundedTemplate(value: string, allowed: ReadonlySet<string>): void {
  const placeholders = [...value.matchAll(placeholderPattern)].map((match) => match[1]);
  if (placeholders.some((placeholder) => !allowed.has(placeholder))) throw new Error("Unknown template placeholder");
  const withoutPlaceholders = value.replace(placeholderPattern, "");
  if (withoutPlaceholders.includes("{{") || withoutPlaceholders.includes("}}")) throw new Error("Malformed template placeholder");
  if (bannedClaim.test(withoutPlaceholders) || numericLiteral.test(withoutPlaceholders)) throw new Error("Unsafe claim or numeric literal");
}

function allAllowed(values: readonly string[], allowed: readonly string[]): boolean {
  return values.every((value) => allowed.includes(value));
}

function templatePlaceholders(value: string): readonly string[] {
  return [...value.matchAll(placeholderPattern)].map((match) => match[1]);
}

function sameValues(values: readonly string[], expected: readonly string[]): boolean {
  return values.length === expected.length && values.every((value, index) => value === expected[index]);
}

function uniqueValues(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

export function validateModelOutput(raw: unknown, context: SidekickPromptContext): SidekickModelOutput {
  const output = schema.parse(raw) as SidekickModelOutput;
  if (output.marketFingerprint !== context.market.fingerprint || output.projectionId !== context.projection.projectionId) {
    throw new Error("Market or projection mismatch");
  }
  if (output.snapshotId !== context.candidate.snapshotId || output.selectedCandidateId !== context.candidate.id) {
    throw new Error("Snapshot or candidate mismatch");
  }
  if (output.decision !== deterministicDecision(context.candidate, context.projection)) {
    throw new Error("Decision contradicts selected candidate");
  }
  if (output.status !== buildFacts(context.candidate).statusLabel) {
    throw new Error("Status contradicts selected candidate");
  }

  if (
    !uniqueValues(output.referencedEvidenceIds) ||
    !uniqueValues(output.referencedPriceZoneIds) ||
    !uniqueValues(output.referencedChartObjectIds) ||
    !allAllowed(output.referencedEvidenceIds, context.allowedEvidenceIds) ||
    !sameValues(output.referencedPriceZoneIds, projectionZoneIds(context.projection)) ||
    !allAllowed(output.referencedChartObjectIds, context.allowedChartObjectIds)
  ) throw new Error("Referenced ID is not allowed");

  const expectedStepIds = context.projection.steps.map((step) => step.id);
  if (!sameValues(output.pathStepItems.map((item) => item.stepId), expectedStepIds)) {
    throw new Error("Projected path steps are missing, duplicated, or reordered");
  }
  for (const [index, item] of output.pathStepItems.entries()) {
    const step = context.projection.steps[index];
    const allowed = new Set<string>([step.zonePlaceholder]);
    if (step.role === "ENTRY_CONFIRMATION") allowed.add("confirmation");
    validateGroundedTemplate(item.textTemplate, allowed);
    if (!templatePlaceholders(item.textTemplate).includes(step.zonePlaceholder)) throw new Error("Projected path step does not reference its zone");
  }

  const reasonEvidenceIds = output.reasonItems.map((item) => item.evidenceId);
  const contradictionEvidenceIds = output.contradictionItems.map((item) => item.evidenceId);
  const itemEvidenceIds = [...reasonEvidenceIds, ...contradictionEvidenceIds];
  if (!uniqueValues(itemEvidenceIds)
    || !allAllowed(reasonEvidenceIds, context.candidate.supportingEvidenceIds)
    || !allAllowed(contradictionEvidenceIds, context.candidate.contradictingEvidenceIds)
    || !itemEvidenceIds.every((value) => output.referencedEvidenceIds.includes(value))) {
    throw new Error("Narrative evidence is not referenced or allowed");
  }

  if (output.historicalStatsTemplate) {
    const statPlaceholders = templatePlaceholders(output.historicalStatsTemplate);
    if (statPlaceholders.length === 0 || statPlaceholders.some((placeholder) => !placeholder.startsWith("stat."))) {
      throw new Error("Historical stats are not grounded");
    }
  }
  const templates = [
    output.headlineTemplate,
    output.openingTemplate,
    output.scenarioLabel,
    output.scenarioExplanationTemplate,
    ...output.reasonItems.map((item) => item.textTemplate),
    ...output.contradictionItems.map((item) => item.textTemplate),
    output.expectedPathTemplate,
    output.entryTemplate,
    output.confirmationTemplate,
    ...output.targetTemplates,
    output.invalidationTemplate,
    output.qualityTemplate,
    output.historicalStatsTemplate,
    output.finalConclusionTemplate,
  ].filter((value): value is string => Boolean(value));
  const allowedPlaceholders = allowedTemplatePlaceholders(context.candidate, context.calibratedStats);
  for (const value of templates) validateGroundedTemplate(value, allowedPlaceholders);

  const entryPlaceholders = templatePlaceholders(output.entryTemplate);
  if (!entryPlaceholders.includes("entryZone")) throw new Error("Entry template does not reference entry zone");
  const invalidationPlaceholders = templatePlaceholders(output.invalidationTemplate);
  if (!invalidationPlaceholders.includes("invalidationZone") || invalidationPlaceholders.some((value) => value !== "invalidationZone")) {
    throw new Error("Invalidation template must reference only the invalidation zone");
  }
  const targetSteps = context.projection.steps.filter((step) => step.role === "TARGET");
  if (output.targetTemplates.length !== targetSteps.length) throw new Error("Target template count does not match projected path");
  for (const [index, value] of output.targetTemplates.entries()) {
    const placeholder = targetSteps[index].zonePlaceholder;
    const used = templatePlaceholders(value);
    if (!used.includes(placeholder) || used.some((item) => item !== placeholder)) throw new Error("Target template does not match its projected zone");
  }

  return output;
}
