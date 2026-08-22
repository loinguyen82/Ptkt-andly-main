import { SIDEKICK_ALERT_POLICY } from "./config";
import { buildSidekickRouteId } from "./price-path";
import type { EntryProjectionCandidate } from "./types";

/** Backward-compatible name; the canonical policy lives in config. */
export const SIDEKICK_ALERT_TRIGGER_POLICY = SIDEKICK_ALERT_POLICY;

const alreadyConfirmed = new Set<EntryProjectionCandidate["state"]>([
  "REACTION_CONFIRMED",
  "TARGET_X_REACHED",
  "TARGET_Y_REACHED",
]);

/**
 * Pure transition guard for consumers that explicitly opt into Sidekick alerts.
 * The dashboard's main confirmed-alert pipeline remains the sole notification
 * owner, so this helper must not be wired as a second emitter.
 */
export function shouldAlert(current: EntryProjectionCandidate, previous?: EntryProjectionCandidate): boolean {
  if (current.scenarioType !== "PRIMARY" || current.state !== "REACTION_CONFIRMED") return false;
  if (!previous || buildSidekickRouteId(previous) !== buildSidekickRouteId(current)) return true;
  return !alreadyConfirmed.has(previous.state);
}
