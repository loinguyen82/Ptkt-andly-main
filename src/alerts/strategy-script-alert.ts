import { fingerprint } from "@/core/fingerprint";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { strategyScriptCompatibleWithFourTabFacts } from "@/features/strategy/fourTabStrategyFacts";
import { evaluateFourTabStrategyScript } from "@/features/strategy/smartChecklistStrategy";
import {
  strategyScriptHash,
  validateStrategyScript,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "@/features/strategy/strategyScript";

const ARMED_KEY = "spidertrade-strategy-script-alerts-v1";
const RUNTIME_KEY = "spidertrade-strategy-script-alert-runtime-v1";
const EVENT_KEY = "spidertrade-strategy-script-alert-events-v1";
const MAX_ARMED_ALERTS = 20;
const MAX_ALERT_EVENTS = 50;

export const STRATEGY_SCRIPT_ALERTS_EVENT = "spidertrade:strategy-script-alerts";

export type StrategyScriptAlertMatchState = "READY" | "NOT_READY" | "UNKNOWN";

export interface ArmedStrategyScriptAlert {
  version: 1;
  id: string;
  symbol: string;
  timeframe: string;
  script: StrategyScript;
  scriptHash: string;
  armedAtCutoff: number;
}

export interface StrategyScriptAlertRuntimeState {
  alertId: string;
  matchState: StrategyScriptAlertMatchState;
  lastEvaluationId: string;
  lastCandleCutoff: number;
}

export interface StrategyScriptInAppAlert {
  id: string;
  source: "STRATEGY_SCRIPT";
  armedAlertId: string;
  scriptId: string;
  scriptName: string;
  entrySide: StrategyScript["entrySide"];
  symbol: string;
  timeframe: string;
  candleCutoff: number;
  scriptHash: string;
  factsHash: string;
  evaluationId: string;
  snapshotIds: string[];
  message: string;
}

export interface StrategyScriptAlertEvaluationResult {
  evaluation: StrategyScriptEvaluation;
  matchState: StrategyScriptAlertMatchState;
  nextState: StrategyScriptAlertRuntimeState;
  event?: StrategyScriptInAppAlert;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function notifyChanged(storage?: StorageLike): void {
  if (storage || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STRATEGY_SCRIPT_ALERTS_EVENT));
}

function normalizeSymbol(value: string): string {
  return value.trim().toUpperCase();
}

function normalizeTimeframe(value: string): string {
  return value.trim();
}

function cloneScript(script: StrategyScript): StrategyScript {
  return {
    ...script,
    id: script.id.trim(),
    name: script.name.trim(),
    description: script.description?.trim() || undefined,
    conditions: script.conditions.map((condition) => ({
      ...condition,
      id: condition.id.trim(),
      label: condition.label.trim(),
      fact: condition.fact.trim(),
      detail: condition.detail?.trim() || undefined,
      values: condition.values ? [...condition.values] : undefined,
    })),
  };
}

export function strategyScriptAlertId(symbol: string, timeframe: string, scriptId: string): string {
  return `strategy-alert:${fingerprint({
    version: 1,
    symbol: normalizeSymbol(symbol),
    timeframe: normalizeTimeframe(timeframe),
    scriptId: scriptId.trim(),
  })}`;
}

export function strategyScriptAlertMatchState(evaluation: StrategyScriptEvaluation): StrategyScriptAlertMatchState {
  if (evaluation.ready) return "READY";
  return evaluation.unknown > 0 ? "UNKNOWN" : "NOT_READY";
}

export function createArmedStrategyScriptAlert(
  script: StrategyScript,
  snapshot: FourTabAnalysisSnapshot,
  baseline: StrategyScriptEvaluation,
): ArmedStrategyScriptAlert {
  if (!strategyScriptCompatibleWithFourTabFacts(script)) {
    throw new Error("Strategy alert requires a Four-Tab-compatible Strategy Script");
  }
  const issues = validateStrategyScript(script);
  if (issues.length > 0) throw new Error(`Invalid strategy alert script: ${issues.join(", ")}`);
  if (!Number.isSafeInteger(snapshot.asOfCloseTime) || snapshot.asOfCloseTime <= 0) {
    throw new Error("Strategy alert requires a valid closed-candle cutoff");
  }

  const cloned = cloneScript(script);
  const hash = strategyScriptHash(cloned);
  if (
    baseline.scriptId !== cloned.id
    || baseline.scriptHash !== hash
    || baseline.context.symbol !== normalizeSymbol(snapshot.symbol)
    || baseline.context.timeframe !== normalizeTimeframe(snapshot.primaryTimeframe)
    || baseline.context.candleCutoff !== snapshot.asOfCloseTime
  ) {
    throw new Error("Strategy alert baseline does not match the current Four-Tab evaluation");
  }

  return {
    version: 1,
    id: strategyScriptAlertId(snapshot.symbol, snapshot.primaryTimeframe, cloned.id),
    symbol: normalizeSymbol(snapshot.symbol),
    timeframe: normalizeTimeframe(snapshot.primaryTimeframe),
    script: cloned,
    scriptHash: hash,
    armedAtCutoff: snapshot.asOfCloseTime,
  };
}

export function baselineStrategyScriptAlertState(
  armed: ArmedStrategyScriptAlert,
  evaluation: StrategyScriptEvaluation,
): StrategyScriptAlertRuntimeState {
  if (evaluation.scriptHash !== armed.scriptHash || evaluation.context.candleCutoff !== armed.armedAtCutoff) {
    throw new Error("Strategy alert baseline state does not match the armed definition");
  }
  return {
    alertId: armed.id,
    matchState: strategyScriptAlertMatchState(evaluation),
    lastEvaluationId: evaluation.evaluationId,
    lastCandleCutoff: evaluation.context.candleCutoff,
  };
}

export function evaluateArmedStrategyScriptAlert(
  armed: ArmedStrategyScriptAlert,
  snapshot: FourTabAnalysisSnapshot,
  closedMarketClose: number,
  previous: StrategyScriptAlertRuntimeState | undefined,
): StrategyScriptAlertEvaluationResult {
  if (
    normalizeSymbol(snapshot.symbol) !== armed.symbol
    || normalizeTimeframe(snapshot.primaryTimeframe) !== armed.timeframe
  ) {
    throw new Error("Strategy alert context does not match the current Four-Tab snapshot");
  }
  if (strategyScriptHash(armed.script) !== armed.scriptHash) {
    throw new Error("Strategy alert script snapshot hash mismatch");
  }

  const evaluation = evaluateFourTabStrategyScript(armed.script, snapshot, closedMarketClose);
  if (evaluation.scriptHash !== armed.scriptHash) {
    throw new Error("Strategy alert evaluation changed the armed script semantics");
  }
  const matchState = strategyScriptAlertMatchState(evaluation);
  const nextState: StrategyScriptAlertRuntimeState = {
    alertId: armed.id,
    matchState,
    lastEvaluationId: evaluation.evaluationId,
    lastCandleCutoff: evaluation.context.candleCutoff,
  };

  const risingEdge = matchState === "READY"
    && previous !== undefined
    && previous.alertId === armed.id
    && previous.matchState !== "READY"
    && previous.lastEvaluationId !== evaluation.evaluationId
    && evaluation.context.candleCutoff > armed.armedAtCutoff
    && evaluation.context.candleCutoff >= previous.lastCandleCutoff;

  const event: StrategyScriptInAppAlert | undefined = risingEdge ? {
    id: `strategy-alert-event:${fingerprint({ armedAlertId: armed.id, evaluationId: evaluation.evaluationId })}`,
    source: "STRATEGY_SCRIPT",
    armedAlertId: armed.id,
    scriptId: armed.script.id,
    scriptName: armed.script.name,
    entrySide: armed.script.entrySide,
    symbol: armed.symbol,
    timeframe: armed.timeframe,
    candleCutoff: evaluation.context.candleCutoff,
    scriptHash: evaluation.scriptHash,
    factsHash: evaluation.factsHash,
    evaluationId: evaluation.evaluationId,
    snapshotIds: [...evaluation.context.snapshotIds],
    message: `${armed.symbol} ${armed.timeframe} · ${armed.script.name} đã MATCH trên nến đóng.`,
  } : undefined;

  return { evaluation, matchState, nextState, event };
}

function isArmedAlert(value: unknown): value is ArmedStrategyScriptAlert {
  if (!value || typeof value !== "object") return false;
  const alert = value as Partial<ArmedStrategyScriptAlert>;
  if (
    alert.version !== 1
    || typeof alert.id !== "string" || !alert.id
    || typeof alert.symbol !== "string" || !alert.symbol
    || typeof alert.timeframe !== "string" || !alert.timeframe
    || typeof alert.scriptHash !== "string" || !alert.scriptHash
    || typeof alert.armedAtCutoff !== "number" || !Number.isSafeInteger(alert.armedAtCutoff) || alert.armedAtCutoff <= 0
    || !alert.script || typeof alert.script !== "object"
  ) return false;
  const script = alert.script as StrategyScript;
  return script.version === 1
    && validateStrategyScript(script).length === 0
    && strategyScriptCompatibleWithFourTabFacts(script)
    && strategyScriptHash(script) === alert.scriptHash
    && strategyScriptAlertId(alert.symbol, alert.timeframe, script.id) === alert.id;
}

function isRuntimeState(value: unknown): value is StrategyScriptAlertRuntimeState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<StrategyScriptAlertRuntimeState>;
  return typeof state.alertId === "string" && Boolean(state.alertId)
    && (state.matchState === "READY" || state.matchState === "NOT_READY" || state.matchState === "UNKNOWN")
    && typeof state.lastEvaluationId === "string" && Boolean(state.lastEvaluationId)
    && typeof state.lastCandleCutoff === "number" && Number.isSafeInteger(state.lastCandleCutoff) && state.lastCandleCutoff > 0;
}

function isAlertEvent(value: unknown): value is StrategyScriptInAppAlert {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<StrategyScriptInAppAlert>;
  return event.source === "STRATEGY_SCRIPT"
    && typeof event.id === "string" && Boolean(event.id)
    && typeof event.armedAlertId === "string" && Boolean(event.armedAlertId)
    && typeof event.scriptId === "string" && Boolean(event.scriptId)
    && typeof event.scriptName === "string" && Boolean(event.scriptName)
    && (event.entrySide === "LONG" || event.entrySide === "SHORT" || event.entrySide === "BOTH")
    && typeof event.symbol === "string" && Boolean(event.symbol)
    && typeof event.timeframe === "string" && Boolean(event.timeframe)
    && typeof event.candleCutoff === "number" && Number.isSafeInteger(event.candleCutoff) && event.candleCutoff > 0
    && typeof event.scriptHash === "string" && Boolean(event.scriptHash)
    && typeof event.factsHash === "string" && Boolean(event.factsHash)
    && typeof event.evaluationId === "string" && Boolean(event.evaluationId)
    && Array.isArray(event.snapshotIds) && event.snapshotIds.every((id) => typeof id === "string" && Boolean(id))
    && typeof event.message === "string" && Boolean(event.message);
}

export function loadArmedStrategyScriptAlerts(storage?: StorageLike): ArmedStrategyScriptAlert[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  try {
    const value: unknown = JSON.parse(target.getItem(ARMED_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value
      .filter(isArmedAlert)
      .filter((alert) => !seen.has(alert.id) && Boolean(seen.add(alert.id)))
      .slice(0, MAX_ARMED_ALERTS);
  } catch {
    return [];
  }
}

export function loadStrategyScriptAlertRuntimeStates(storage?: StorageLike): StrategyScriptAlertRuntimeState[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  try {
    const value: unknown = JSON.parse(target.getItem(RUNTIME_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.filter(isRuntimeState).filter((state) => !seen.has(state.alertId) && Boolean(seen.add(state.alertId)));
  } catch {
    return [];
  }
}

export function saveStrategyScriptAlertRuntimeState(
  state: StrategyScriptAlertRuntimeState,
  storage?: StorageLike,
): void {
  if (!isRuntimeState(state)) throw new Error("Invalid strategy alert runtime state");
  const target = resolveStorage(storage);
  if (!target) return;
  const next = [state, ...loadStrategyScriptAlertRuntimeStates(storage).filter((item) => item.alertId !== state.alertId)];
  try { target.setItem(RUNTIME_KEY, JSON.stringify(next)); } catch { /* Runtime persistence is best-effort. */ }
}

export function armStrategyScriptAlert(
  script: StrategyScript,
  snapshot: FourTabAnalysisSnapshot,
  baseline: StrategyScriptEvaluation,
  storage?: StorageLike,
): ArmedStrategyScriptAlert {
  const armed = createArmedStrategyScriptAlert(script, snapshot, baseline);
  const target = resolveStorage(storage);
  if (target) {
    const next = [armed, ...loadArmedStrategyScriptAlerts(storage).filter((item) => item.id !== armed.id)].slice(0, MAX_ARMED_ALERTS);
    try {
      target.setItem(ARMED_KEY, JSON.stringify(next));
      saveStrategyScriptAlertRuntimeState(baselineStrategyScriptAlertState(armed, baseline), storage);
    } catch {
      // The returned definition remains usable even when browser persistence is unavailable.
    }
  }
  notifyChanged(storage);
  return armed;
}

export function disarmStrategyScriptAlert(id: string, storage?: StorageLike): boolean {
  const normalized = id.trim();
  const target = resolveStorage(storage);
  if (!target || !normalized) return false;
  const armed = loadArmedStrategyScriptAlerts(storage);
  if (!armed.some((item) => item.id === normalized)) return false;
  const runtime = loadStrategyScriptAlertRuntimeStates(storage).filter((item) => item.alertId !== normalized);
  try {
    target.setItem(ARMED_KEY, JSON.stringify(armed.filter((item) => item.id !== normalized)));
    target.setItem(RUNTIME_KEY, JSON.stringify(runtime));
  } catch {
    return false;
  }
  notifyChanged(storage);
  return true;
}

export function loadStrategyScriptAlertEvents(storage?: StorageLike): readonly StrategyScriptInAppAlert[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  try {
    const value: unknown = JSON.parse(target.getItem(EVENT_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.filter(isAlertEvent).filter((event) => !seen.has(event.id) && Boolean(seen.add(event.id))).slice(0, MAX_ALERT_EVENTS);
  } catch {
    return [];
  }
}

export function saveStrategyScriptAlertEvent(
  event: StrategyScriptInAppAlert,
  storage?: StorageLike,
): readonly StrategyScriptInAppAlert[] {
  if (!isAlertEvent(event)) throw new Error("Invalid strategy script alert event");
  const next = [event, ...loadStrategyScriptAlertEvents(storage).filter((item) => item.id !== event.id)].slice(0, MAX_ALERT_EVENTS);
  const target = resolveStorage(storage);
  try { target?.setItem(EVENT_KEY, JSON.stringify(next)); } catch { /* Keep the in-memory result usable. */ }
  return next;
}
