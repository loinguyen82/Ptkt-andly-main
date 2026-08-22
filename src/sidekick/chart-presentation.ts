import { SIDEKICK_CHART_BUDGET } from "./config";
import type { EntryProjectionCandidate, SidekickChartOperation, SidekickPricePathProjection } from "./types";
import { plainTradingText, targetDisplayLabel } from "../presentation/everyday-language";

export function buildChartOperations(
  candidate: EntryProjectionCandidate,
  options: {
    viewport?: "MOBILE" | "DESKTOP";
    presentationMode?: "HIGHLIGHT" | "TEXT_ONLY";
    visibleIds?: ReadonlySet<string>;
    projection?: SidekickPricePathProjection;
  } = {},
): readonly SidekickChartOperation[] {
  if (options.presentationMode === "TEXT_ONLY") return [];

  const routePoints = options.projection
    ? [...new Map(options.projection.steps.map((step) => [step.zoneId, { zoneId: step.zoneId, zone: step.zone }])).values()]
    : [];
  const routeOperation: SidekickChartOperation | null = routePoints.length > 0
    ? { type: "PROJECTED_PATH", side: candidate.side, points: routePoints }
    : options.projection
      ? null
      : { type: "GUIDE_PATH", fromZoneId: candidate.executableEntry.entryZoneId, toZoneId: candidate.expectedDestination.zoneId, side: candidate.side };
  const essential: SidekickChartOperation[] = [
    { type: "FOCUS_ZONE", zoneId: candidate.executableEntry.entryZoneId, role: "ENTRY", zone: candidate.executableEntry.entryZone, label: "Vùng theo dõi" },
    { type: "FOCUS_ZONE", zoneId: candidate.expectedDestination.zoneId, role: "DESTINATION", zone: candidate.expectedDestination.zone, label: plainTradingText(candidate.expectedDestination.description) },
    { type: "FOCUS_ZONE", zoneId: candidate.invalidation.zoneId, role: "INVALIDATION", zone: candidate.invalidation.zone, label: "Mốc bỏ kịch bản" },
    ...(routeOperation ? [routeOperation] : []),
  ];
  const targetOperations: SidekickChartOperation[] = candidate.targets
    .filter((target) => target.zoneId !== candidate.expectedDestination.zoneId)
    .map((target) => ({ type: "FOCUS_ZONE" as const, zoneId: target.zoneId, role: "TARGET" as const, zone: target.zone, label: targetDisplayLabel(target.label) }));
  const objectOperations: SidekickChartOperation[] = candidate.chartObjectIds.map((objectId) => options.visibleIds?.has(objectId)
    ? { type: "EMPHASIZE_EXISTING" as const, objectId }
    : { type: "TEMPORARY_REFERENCE" as const, objectId, engineId: candidate.primarySource.engineId });
  const budget = options.viewport === "MOBILE" ? SIDEKICK_CHART_BUDGET.mobile : SIDEKICK_CHART_BUDGET.desktop;
  return [...essential, ...targetOperations, ...objectOperations].slice(0, budget);
}
