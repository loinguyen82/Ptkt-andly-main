import type { DisplayStatus, EntryProjectionCandidate, SidekickFacts, SidekickModelOutput, SidekickPricePathProjection } from "./types";
import { analysisSourceDisplayLabel, plainTradingText, targetDisplayLabel } from "../presentation/everyday-language";

const stateStatus = (state: EntryProjectionCandidate["state"]): DisplayStatus => ({
  PROJECTED: "ĐIỂM_CHỜ",
  ACTIVE: "ĐANG_TIẾP_CẬN",
  APPROACHING: "ĐANG_TIẾP_CẬN",
  TOUCHED: "ĐÃ_CHẠM",
  FILLED: "ĐÃ_KHỚP",
  BREAK_CONFIRMED: "ĐANG_HÌNH_THÀNH",
  REACTION_FORMING: "ĐANG_HÌNH_THÀNH",
  REACTION_CONFIRMED: "ĐÃ_XÁC_NHẬN",
  TARGET_X_REACHED: "ĐÃ_XÁC_NHẬN",
  TARGET_Y_REACHED: "ĐÃ_XÁC_NHẬN",
  FAILED: "ĐÃ_VÔ_HIỆU",
  EXPIRED: "ĐÃ_HẾT_HẠN",
  CANCELLED: "ĐÃ_HẾT_HẠN",
} as const)[state];

const formatNumber = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 8 });
const formatZone = (zone: { low: number; high: number }) => zone.low === zone.high ? formatNumber(zone.low) : `${formatNumber(zone.low)}–${formatNumber(zone.high)}`;
const calibratedStatEntries = (calibratedStats?: Readonly<Record<string, number>>) => Object.entries(calibratedStats ?? {})
  .filter(([key, value]) => /^[A-Za-z][A-Za-z0-9_-]*$/u.test(key) && Number.isFinite(value));

export function buildFacts(candidate: EntryProjectionCandidate, stale = false): SidekickFacts {
  return {
    candidateId: candidate.id,
    side: candidate.side,
    state: candidate.state,
    statusLabel: stateStatus(candidate.state),
    entryLabel: formatZone(candidate.executableEntry.entryZone),
    sourceLabel: analysisSourceDisplayLabel(candidate.primarySource.engineId || candidate.primarySource.label),
    expectedDestinationLabel: plainTradingText(candidate.expectedDestination.description),
    targetLabels: candidate.targets.map((target) => targetDisplayLabel(target.label)),
    invalidationLabel: plainTradingText(candidate.invalidation.condition),
    qualityLabel: candidate.setupQuality.label,
    stale,
  };
}

export function allowedTemplatePlaceholders(candidate: EntryProjectionCandidate, calibratedStats?: Readonly<Record<string, number>>): ReadonlySet<string> {
  const placeholders = new Set(["entry", "entryZone", "destinationZone", "invalidationZone", "source", "confirmation", "quality"]);
  for (const target of candidate.targets) placeholders.add(`target${target.label}`);
  for (const [key] of calibratedStatEntries(calibratedStats)) placeholders.add(`stat.${key}`);
  return placeholders;
}

function templateValues(candidate: EntryProjectionCandidate, calibratedStats?: Readonly<Record<string, number>>): Readonly<Record<string, string>> {
  const values: Record<string, string> = {
    entry: formatNumber(candidate.executableEntry.displayPrice),
    entryZone: formatZone(candidate.executableEntry.entryZone),
    destinationZone: formatZone(candidate.expectedDestination.zone),
    invalidationZone: formatZone(candidate.invalidation.zone),
    source: analysisSourceDisplayLabel(candidate.primarySource.engineId || candidate.primarySource.label),
    confirmation: plainTradingText(candidate.confirmationCondition),
    quality: candidate.setupQuality.label,
  };
  for (const target of candidate.targets) values[`target${target.label}`] = formatZone(target.zone);
  for (const [key, value] of calibratedStatEntries(calibratedStats)) values[`stat.${key}`] = formatNumber(value);
  return values;
}

export function renderTemplate(template: string, candidate: EntryProjectionCandidate, calibratedStats?: Readonly<Record<string, number>>): string {
  const values = templateValues(candidate, calibratedStats);
  return template.replace(/\{\{([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)?)\}\}/g, (match, key: string) => values[key] ?? match);
}

export function renderNarrative(
  output: SidekickModelOutput,
  candidate: EntryProjectionCandidate,
  projection: SidekickPricePathProjection,
  calibratedStats?: Readonly<Record<string, number>>,
) {
  const render = (template: string) => plainTradingText(renderTemplate(template, candidate, calibratedStats));
  return {
    headline: render(output.headlineTemplate),
    opening: render(output.openingTemplate),
    scenario: `${output.scenarioLabel}: ${render(output.scenarioExplanationTemplate)}`,
    reasons: output.reasonItems.map((item) => render(item.textTemplate)),
    contradictions: output.contradictionItems.map((item) => render(item.textTemplate)),
    expectedPath: render(output.expectedPathTemplate),
    pathSteps: projection.steps.map((step) => render(output.pathStepItems.find((item) => item.stepId === step.id)?.textTemplate ?? step.instruction)),
    entry: render(output.entryTemplate),
    confirmation: render(output.confirmationTemplate),
    targets: output.targetTemplates.map(render),
    invalidation: render(output.invalidationTemplate),
    quality: render(output.qualityTemplate),
    historicalStats: output.historicalStatsTemplate ? render(output.historicalStatsTemplate) : undefined,
    finalConclusion: render(output.finalConclusionTemplate),
  };
}
