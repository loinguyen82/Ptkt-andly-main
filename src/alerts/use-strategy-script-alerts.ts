import { useEffect, useState } from "react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { matchingClosedMarketClose } from "@/features/strategy/smartChecklistStrategy";
import {
  STRATEGY_SCRIPT_ALERTS_EVENT,
  evaluateArmedStrategyScriptAlert,
  loadArmedStrategyScriptAlerts,
  loadStrategyScriptAlertEvents,
  loadStrategyScriptAlertRuntimeStates,
  saveStrategyScriptAlertEvent,
  saveStrategyScriptAlertRuntimeState,
  type ArmedStrategyScriptAlert,
  type StrategyScriptInAppAlert,
} from "./strategy-script-alert";

function matchesSnapshot(alert: ArmedStrategyScriptAlert, snapshot: FourTabAnalysisSnapshot): boolean {
  return alert.symbol === snapshot.symbol.trim().toUpperCase()
    && alert.timeframe === snapshot.primaryTimeframe.trim();
}

export function useStrategyScriptAlerts(snapshot: FourTabAnalysisSnapshot | null): readonly StrategyScriptInAppAlert[] {
  const [armed, setArmed] = useState<ArmedStrategyScriptAlert[]>(loadArmedStrategyScriptAlerts);
  const [events, setEvents] = useState<readonly StrategyScriptInAppAlert[]>(loadStrategyScriptAlertEvents);

  useEffect(() => {
    const refresh = () => setArmed(loadArmedStrategyScriptAlerts());
    window.addEventListener(STRATEGY_SCRIPT_ALERTS_EVENT, refresh);
    return () => window.removeEventListener(STRATEGY_SCRIPT_ALERTS_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    const closedMarketClose = matchingClosedMarketClose(snapshot);
    // Missing the exact primary closed candle is UNKNOWN. Do not advance edge
    // state or emit an event: this can miss an alert, but can never invent one
    // from a live/forming/adjacent price.
    if (closedMarketClose === undefined) return;

    const states = new Map(loadStrategyScriptAlertRuntimeStates().map((state) => [state.alertId, state]));
    let emitted = false;

    for (const alert of armed) {
      if (!matchesSnapshot(alert, snapshot)) continue;
      try {
        const result = evaluateArmedStrategyScriptAlert(alert, snapshot, closedMarketClose, states.get(alert.id));
        saveStrategyScriptAlertRuntimeState(result.nextState);
        states.set(alert.id, result.nextState);
        if (result.event) {
          saveStrategyScriptAlertEvent(result.event);
          emitted = true;
        }
      } catch {
        // Invalid/corrupt definitions fail closed. Storage validation should
        // normally remove them before this point; never emit from a bad rule.
      }
    }

    if (emitted) setEvents(loadStrategyScriptAlertEvents());
  }, [armed, snapshot]);

  if (!snapshot) return [];
  const symbol = snapshot.symbol.trim().toUpperCase();
  const timeframe = snapshot.primaryTimeframe.trim();
  return events.filter((event) => event.symbol === symbol && event.timeframe === timeframe);
}
