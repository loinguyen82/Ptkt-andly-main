import type { StrategyFacts } from "./ruleEngine";

export interface BoundaryLifecycleFactSource {
  readonly state: string;
  readonly reason: string;
  readonly transition: boolean;
  readonly distanceToZoneBps: number;
  readonly touchedThisCandle: boolean;
  readonly touchCount: number;
  readonly breakStreak: number;
  readonly lastTouchedAt?: number;
}

/**
 * Convert a boundary lifecycle evaluation into the scalar fact domain consumed
 * by Strategy Script / Smart Checklist / Scanner-style condition evaluation.
 * Keeping this adapter generic avoids coupling the rule engine to alert runtime.
 */
export function boundaryLifecycleFacts(
  prefix: string,
  lifecycle: BoundaryLifecycleFactSource | undefined,
): StrategyFacts {
  const normalizedPrefix = prefix.trim().replace(/\.+$/u, "");
  if (!normalizedPrefix) throw new Error("Boundary lifecycle fact prefix is required");

  return {
    [`${normalizedPrefix}.state`]: lifecycle?.state,
    [`${normalizedPrefix}.reason`]: lifecycle?.reason,
    [`${normalizedPrefix}.transition`]: lifecycle?.transition,
    [`${normalizedPrefix}.distanceBps`]: lifecycle?.distanceToZoneBps,
    [`${normalizedPrefix}.touchedThisCandle`]: lifecycle?.touchedThisCandle,
    [`${normalizedPrefix}.touchCount`]: lifecycle?.touchCount,
    [`${normalizedPrefix}.breakStreak`]: lifecycle?.breakStreak,
    [`${normalizedPrefix}.lastTouchedAt`]: lifecycle?.lastTouchedAt,
  };
}
