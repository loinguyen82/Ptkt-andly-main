import { isActionableRoute, type FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { fingerprint } from "@/core/fingerprint";

export const ALERT_TRIGGER_POLICY = "CONFIRMED_ONLY" as const;
export interface InAppAlert { id: string; scenarioId: string; snapshotId: string; symbol: string; timeframe: string; confirmedAt: number; direction: "BULLISH" | "BEARISH"; message: string; }

export function confirmedAlert(snapshot: FourTabAnalysisSnapshot): InAppAlert | null {
  const scenario = snapshot.decisionScenario;
  if (!snapshot.snapshotId.trim() || !snapshot.symbol.trim() || !snapshot.primaryTimeframe.trim() || scenario.state !== "CONFIRMED" || !Number.isFinite(scenario.confirmedAt) || (scenario.confirmedAt ?? 0) <= 0 || scenario.confirmedAt! > snapshot.asOfCloseTime || scenario.direction === "NEUTRAL" || snapshot.dataCoverage?.label === "THIẾU DỮ LIỆU") return null;
  const branch = scenario.branches?.find((item) => item.type === "PRIMARY");
  if (!branch?.checkpoint || !branch.targetX || !branch.invalidation || branch.direction !== scenario.direction || snapshot.directionStructure.direction !== scenario.direction || scenario.targetX?.id !== branch.targetX.id || scenario.invalidation?.id !== branch.invalidation.id || snapshot.priceMap.checkpoint?.id !== branch.checkpoint.id || snapshot.priceMap.targetX?.id !== branch.targetX.id || snapshot.priceMap.invalidation?.id !== branch.invalidation.id || !isActionableRoute(scenario.direction, branch.checkpoint, branch.targetX, branch.invalidation)) return null;
  const scenarioId = `scenario:${fingerprint({ symbol: snapshot.symbol, timeframe: snapshot.primaryTimeframe, direction: scenario.direction, checkpointId: branch.checkpoint.id, invalidationId: branch.invalidation.id })}`;
  return { id: `alert:${fingerprint({ scenarioId, confirmedAt: scenario.confirmedAt })}`, scenarioId, snapshotId: snapshot.snapshotId, symbol: snapshot.symbol, timeframe: snapshot.primaryTimeframe, confirmedAt: scenario.confirmedAt, direction: scenario.direction, message: `${snapshot.symbol} ${snapshot.primaryTimeframe} · kịch bản ${scenario.direction === "BULLISH" ? "tăng" : "giảm"} đã xác nhận.` };
}

export class ConfirmedAlertStore {
  private readonly emitted = new Set<string>();
  constructor(initialAlertIds: Iterable<string> = []) { for (const id of initialAlertIds) this.emitted.add(id); }
  evaluate(snapshot: FourTabAnalysisSnapshot): InAppAlert | null {
    const alert = confirmedAlert(snapshot);
    if (!alert || this.emitted.has(alert.id)) return null;
    this.emitted.add(alert.id);
    return alert;
  }
}
