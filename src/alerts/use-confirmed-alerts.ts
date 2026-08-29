import { useEffect, useRef, useState } from "react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { matchingClosedMarketHistory } from "@/features/strategy/smartChecklistStrategy";
import { ConfirmedAlertStore, type InAppAlert } from "./confirmed-alert";
import { loadInAppAlerts, saveInAppAlert } from "./alert-storage";
import { boundaryLifecycleAlerts, type BoundaryLifecycleInAppAlert } from "./boundary-lifecycle-alert";
import {
  loadBoundaryLifecycleAlerts,
  saveBoundaryLifecycleAlerts,
} from "./boundary-lifecycle-alert-storage";
import { useStrategyScriptAlerts } from "./use-strategy-script-alerts";
import type { StrategyScriptInAppAlert } from "./strategy-script-alert";

export type DashboardStrategyScriptAlert = StrategyScriptInAppAlert & { confirmedAt: number };
export type DashboardInAppAlert = InAppAlert | DashboardStrategyScriptAlert | BoundaryLifecycleInAppAlert;

function dashboardStrategyAlert(alert: StrategyScriptInAppAlert): DashboardStrategyScriptAlert {
  return { ...alert, confirmedAt: alert.candleCutoff };
}

export function useConfirmedAlerts(snapshot: FourTabAnalysisSnapshot | null): readonly DashboardInAppAlert[] {
  const strategyAlerts = useStrategyScriptAlerts(snapshot);
  const initialAlerts = useRef<readonly InAppAlert[] | null>(null);
  if (initialAlerts.current === null) initialAlerts.current = loadInAppAlerts();
  const initialBoundaryAlerts = useRef<readonly BoundaryLifecycleInAppAlert[] | null>(null);
  if (initialBoundaryAlerts.current === null) initialBoundaryAlerts.current = loadBoundaryLifecycleAlerts();
  const store = useRef<ConfirmedAlertStore | null>(null);
  if (store.current === null) store.current = new ConfirmedAlertStore(initialAlerts.current.map((alert) => alert.id));
  const [alerts, setAlerts] = useState<readonly InAppAlert[]>(initialAlerts.current);
  const [boundaryAlerts, setBoundaryAlerts] = useState<readonly BoundaryLifecycleInAppAlert[]>(initialBoundaryAlerts.current);

  useEffect(() => {
    if (!snapshot) return;
    const alert = store.current.evaluate(snapshot);
    if (alert) setAlerts(saveInAppAlert(alert));

    const lifecycleEvents = boundaryLifecycleAlerts(snapshot, matchingClosedMarketHistory(snapshot));
    if (lifecycleEvents.length > 0) setBoundaryAlerts(saveBoundaryLifecycleAlerts(lifecycleEvents));
  }, [snapshot]);
  if (!snapshot) return [];

  const scenarioAlerts = alerts.filter(
    (alert) => alert.symbol === snapshot.symbol && alert.timeframe === snapshot.primaryTimeframe,
  );
  const routeAlerts = boundaryAlerts.filter(
    (alert) => alert.symbol === snapshot.symbol && alert.timeframe === snapshot.primaryTimeframe,
  );
  return [...strategyAlerts.map(dashboardStrategyAlert), ...routeAlerts, ...scenarioAlerts]
    .sort((left, right) => right.confirmedAt - left.confirmedAt);
}
