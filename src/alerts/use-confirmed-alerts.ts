import { useEffect, useRef, useState } from "react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { ConfirmedAlertStore, type InAppAlert } from "./confirmed-alert";
import { loadInAppAlerts, saveInAppAlert } from "./alert-storage";
import { useStrategyScriptAlerts } from "./use-strategy-script-alerts";
import type { StrategyScriptInAppAlert } from "./strategy-script-alert";

export type DashboardInAppAlert = InAppAlert | StrategyScriptInAppAlert;

function alertTimestamp(alert: DashboardInAppAlert): number {
  return "candleCutoff" in alert ? alert.candleCutoff : alert.confirmedAt;
}

export function useConfirmedAlerts(snapshot: FourTabAnalysisSnapshot | null): readonly DashboardInAppAlert[] {
  const strategyAlerts = useStrategyScriptAlerts(snapshot);
  const initialAlerts = useRef<readonly InAppAlert[] | null>(null);
  if (initialAlerts.current === null) initialAlerts.current = loadInAppAlerts();
  const store = useRef<ConfirmedAlertStore | null>(null);
  if (store.current === null) store.current = new ConfirmedAlertStore(initialAlerts.current.map((alert) => alert.id));
  const [alerts, setAlerts] = useState<readonly InAppAlert[]>(initialAlerts.current);
  useEffect(() => {
    if (!snapshot) return;
    const alert = store.current.evaluate(snapshot);
    if (alert) setAlerts(saveInAppAlert(alert));
  }, [snapshot]);
  if (!snapshot) return [];

  const scenarioAlerts = alerts.filter(
    (alert) => alert.symbol === snapshot.symbol && alert.timeframe === snapshot.primaryTimeframe,
  );
  return [...strategyAlerts, ...scenarioAlerts].sort((left, right) => alertTimestamp(right) - alertTimestamp(left));
}
