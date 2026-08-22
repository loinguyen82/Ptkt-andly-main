import { useEffect, useRef, useState } from "react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { ConfirmedAlertStore, type InAppAlert } from "./confirmed-alert";
import { loadInAppAlerts, saveInAppAlert } from "./alert-storage";

export function useConfirmedAlerts(snapshot: FourTabAnalysisSnapshot | null): readonly InAppAlert[] {
  const initialAlerts = useRef<readonly InAppAlert[] | null>(null);
  if (initialAlerts.current === null) initialAlerts.current = loadInAppAlerts();
  const store = useRef<ConfirmedAlertStore | null>(null);
  if (store.current === null) store.current = new ConfirmedAlertStore(initialAlerts.current.map((alert) => alert.id));
  const [alerts, setAlerts] = useState<readonly InAppAlert[]>(initialAlerts.current);
  useEffect(() => { if (!snapshot) return; const alert = store.current.evaluate(snapshot); if (alert) setAlerts(saveInAppAlert(alert)); }, [snapshot]);
  if (!snapshot) return [];
  return alerts.filter((alert) => alert.symbol === snapshot.symbol && alert.timeframe === snapshot.primaryTimeframe);
}
