import { timeframes, type Timeframe } from "@/data/tradingData";
import type { StrategyCondition } from "./ruleEngine";
import {
  strategyScriptHash,
  validateStrategyScript,
  type StrategyScript,
} from "./strategyScript";
import type {
  ArmedPaperStrategyBot,
  ArmedPaperStrategyBotResult,
  PaperStrategyBotEvent,
  PaperStrategyBotEventType,
  PaperStrategyBotRuntimeState,
} from "./paperStrategyBot";

export const PAPER_STRATEGY_BOT_SESSION_KEY = "spidertrade-paper-strategy-bot-session-v1";
export const PAPER_STRATEGY_BOT_SESSION_EVENT = "spidertrade:paper-strategy-bot-session";
const MAX_EVENTS = 100;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PaperStrategyBotSession {
  version: 1;
  bot: ArmedPaperStrategyBot;
  state: PaperStrategyBotRuntimeState;
  events: PaperStrategyBotEvent[];
  updatedAt: number;
  error?: string;
}

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isScalar(value: unknown): value is number | string | boolean {
  return typeof value === "string"
    || typeof value === "boolean"
    || isFiniteNumber(value);
}

function validTimeframe(value: unknown): value is Timeframe {
  return typeof value === "string" && timeframes.some((timeframe) => timeframe === value);
}

function validStrategyCondition(value: unknown): value is StrategyCondition {
  if (!isRecord(value)) return false;
  if (
    typeof value.id !== "string"
    || typeof value.label !== "string"
    || typeof value.fact !== "string"
    || (value.operator !== "GT"
      && value.operator !== "GTE"
      && value.operator !== "LT"
      && value.operator !== "LTE"
      && value.operator !== "EQ"
      && value.operator !== "NEQ"
      && value.operator !== "BETWEEN"
      && value.operator !== "IN")
  ) return false;
  if (value.value !== undefined && !isScalar(value.value)) return false;
  if (value.max !== undefined && !isFiniteNumber(value.max)) return false;
  if (value.values !== undefined && (!Array.isArray(value.values) || !value.values.every(isScalar))) return false;
  if (value.weight !== undefined && !isFiniteNumber(value.weight)) return false;
  if (value.required !== undefined && typeof value.required !== "boolean") return false;
  if (value.detail !== undefined && typeof value.detail !== "string") return false;
  if (value.timeframe !== undefined && typeof value.timeframe !== "string") return false;
  if (value.candlesAgo !== undefined && (!Number.isSafeInteger(value.candlesAgo) || Number(value.candlesAgo) < 0)) return false;
  return true;
}

function parseStrategyScript(value: unknown): StrategyScript | undefined {
  if (!isRecord(value) || value.version !== 1) return undefined;

  const id = value.id;
  const name = value.name;
  const description = value.description;
  const mode = value.mode;
  const conditions = value.conditions;
  const entrySide = value.entrySide;
  const timeframePolicy = value.timeframePolicy;
  const minScore = value.minScore;
  const minCoverage = value.minCoverage;

  if (
    typeof id !== "string"
    || typeof name !== "string"
    || (description !== undefined && typeof description !== "string")
    || (mode !== "ALL" && mode !== "ANY" && mode !== "NONE" && mode !== "WEIGHTED")
    || !Array.isArray(conditions)
    || !conditions.every(validStrategyCondition)
    || (entrySide !== "LONG" && entrySide !== "SHORT" && entrySide !== "BOTH")
    || (timeframePolicy !== "PRIMARY" && timeframePolicy !== "MULTI_TIMEFRAME")
    || (minScore !== undefined && !isFiniteNumber(minScore))
    || (minCoverage !== undefined && !isFiniteNumber(minCoverage))
  ) return undefined;

  const script: StrategyScript = {
    version: 1,
    id,
    name,
    mode,
    conditions,
    entrySide,
    timeframePolicy,
    ...(typeof description === "string" ? { description } : {}),
    ...(typeof minScore === "number" ? { minScore } : {}),
    ...(typeof minCoverage === "number" ? { minCoverage } : {}),
  };
  return validateStrategyScript(script).length === 0 ? script : undefined;
}

function validEventType(value: unknown): value is PaperStrategyBotEventType {
  return value === "ENTRY_SIGNAL"
    || value === "EXIT_SIGNAL"
    || value === "ENTRY_EXECUTED"
    || value === "EXIT_EXECUTED"
    || value === "MISSED_NEXT_OPEN"
    || value === "POSITION_ALREADY_CLOSED"
    || value === "ORDER_REJECTED";
}

function validBot(value: unknown): value is ArmedPaperStrategyBot {
  if (!isRecord(value) || value.version !== 1) return false;
  const entryScript = parseStrategyScript(value.entryScript);
  if (!entryScript) return false;
  const exitScript = value.exitScript === undefined ? undefined : parseStrategyScript(value.exitScript);
  if (value.exitScript !== undefined && !exitScript) return false;
  if (
    typeof value.id !== "string"
    || !value.id.trim()
    || typeof value.name !== "string"
    || !value.name.trim()
    || typeof value.symbol !== "string"
    || !value.symbol.trim()
    || typeof value.apiSymbol !== "string"
    || !value.apiSymbol.trim()
    || !validTimeframe(value.timeframe)
    || (value.direction !== "LONG" && value.direction !== "SHORT")
    || (value.marginMode !== "CROSS" && value.marginMode !== "ISOLATED")
    || typeof value.entryScriptHash !== "string"
    || typeof value.configHash !== "string"
    || typeof value.leverage !== "number"
    || !Number.isInteger(value.leverage)
    || value.leverage < 1
    || value.leverage > 125
    || typeof value.margin !== "number"
    || !Number.isFinite(value.margin)
    || value.margin <= 0
    || typeof value.armedAtCutoff !== "number"
    || !Number.isSafeInteger(value.armedAtCutoff)
    || value.armedAtCutoff <= 0
  ) return false;
  if (strategyScriptHash(entryScript) !== value.entryScriptHash) return false;
  if (exitScript) {
    if (typeof value.exitScriptHash !== "string" || strategyScriptHash(exitScript) !== value.exitScriptHash) return false;
  } else if (value.exitScriptHash !== undefined) return false;
  return true;
}

function validState(value: unknown, bot: ArmedPaperStrategyBot): value is PaperStrategyBotRuntimeState {
  if (!isRecord(value)) return false;
  if (
    value.botId !== bot.id
    || value.configHash !== bot.configHash
    || typeof value.lastEvaluatedCutoff !== "number"
    || !Number.isSafeInteger(value.lastEvaluatedCutoff)
    || value.lastEvaluatedCutoff <= 0
  ) return false;
  if (value.positionId !== undefined && typeof value.positionId !== "string") return false;
  const pending = value.pending;
  if (pending === undefined) return true;
  return isRecord(pending)
    && (pending.kind === "ENTRY" || pending.kind === "EXIT")
    && typeof pending.signalCutoff === "number"
    && Number.isSafeInteger(pending.signalCutoff)
    && pending.signalCutoff > 0
    && typeof pending.evaluationId === "string"
    && typeof pending.factsHash === "string"
    && typeof pending.scriptHash === "string"
    && Array.isArray(pending.snapshotIds)
    && pending.snapshotIds.every((item) => typeof item === "string" && Boolean(item.trim()));
}

function validEvent(value: unknown, bot: ArmedPaperStrategyBot): value is PaperStrategyBotEvent {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && validEventType(value.type)
    && value.botId === bot.id
    && value.configHash === bot.configHash
    && value.symbol === bot.symbol
    && value.timeframe === bot.timeframe
    && value.direction === bot.direction
    && typeof value.signalCutoff === "number"
    && Number.isSafeInteger(value.signalCutoff)
    && value.signalCutoff > 0
    && typeof value.evaluationId === "string"
    && typeof value.factsHash === "string"
    && typeof value.scriptHash === "string"
    && Array.isArray(value.snapshotIds)
    && value.snapshotIds.every((item) => typeof item === "string" && Boolean(item.trim()))
    && (value.executionOpenTime === undefined || (typeof value.executionOpenTime === "number" && Number.isSafeInteger(value.executionOpenTime) && value.executionOpenTime > 0))
    && (value.executionPrice === undefined || (isFiniteNumber(value.executionPrice) && value.executionPrice > 0))
    && (value.positionId === undefined || typeof value.positionId === "string")
    && (value.detail === undefined || typeof value.detail === "string");
}

function parseSession(value: unknown): PaperStrategyBotSession | undefined {
  if (!isRecord(value) || value.version !== 1 || !validBot(value.bot)) return undefined;
  const bot = value.bot;
  if (!validState(value.state, bot)) return undefined;
  const state = value.state;
  const updatedAt = value.updatedAt;
  if (typeof updatedAt !== "number" || !Number.isSafeInteger(updatedAt) || updatedAt < 0) return undefined;
  const events = Array.isArray(value.events)
    ? value.events.filter((event) => validEvent(event, bot)).slice(-MAX_EVENTS)
    : [];
  return {
    version: 1,
    bot,
    state,
    events,
    updatedAt,
    ...(typeof value.error === "string" && value.error.trim() ? { error: value.error.trim() } : {}),
  };
}

function notify(storage?: StorageLike): void {
  if (storage || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PAPER_STRATEGY_BOT_SESSION_EVENT));
}

export function loadPaperStrategyBotSession(storage?: StorageLike): PaperStrategyBotSession | undefined {
  const target = resolveStorage(storage);
  if (!target) return undefined;
  try {
    return parseSession(JSON.parse(target.getItem(PAPER_STRATEGY_BOT_SESSION_KEY) ?? "null"));
  } catch {
    return undefined;
  }
}

export function savePaperStrategyBotSession(session: PaperStrategyBotSession, storage?: StorageLike): void {
  const target = resolveStorage(storage);
  if (!target) return;
  const valid = parseSession(session);
  if (!valid) throw new Error("Invalid paper Strategy Bot session");
  try {
    target.setItem(PAPER_STRATEGY_BOT_SESSION_KEY, JSON.stringify(valid));
    notify(storage);
  } catch {
    // Persistence is best-effort; the caller can continue with the in-memory render.
  }
}

export function clearPaperStrategyBotSession(storage?: StorageLike): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.removeItem(PAPER_STRATEGY_BOT_SESSION_KEY);
    notify(storage);
  } catch {
    // Best-effort cleanup only.
  }
}

export function paperStrategyBotSessionFromArm(
  result: ArmedPaperStrategyBotResult,
  now = Date.now(),
): PaperStrategyBotSession {
  return {
    version: 1,
    bot: result.bot,
    state: result.state,
    events: [],
    updatedAt: now,
  };
}

export function updatePaperStrategyBotSession(
  current: PaperStrategyBotSession,
  state: PaperStrategyBotRuntimeState,
  event?: PaperStrategyBotEvent,
  error?: string,
  now = Date.now(),
): PaperStrategyBotSession {
  if (state.botId !== current.bot.id || state.configHash !== current.bot.configHash) {
    throw new Error("Paper Strategy Bot session update does not match the armed bot");
  }
  const events = event
    ? [...current.events.filter((item) => item.id !== event.id), event].slice(-MAX_EVENTS)
    : current.events;
  return {
    ...current,
    state,
    events,
    updatedAt: now,
    ...(error?.trim() ? { error: error.trim() } : { error: undefined }),
  };
}

export function subscribePaperStrategyBotSession(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onCustom = () => listener();
  const onStorage = (event: StorageEvent) => {
    if (event.key === PAPER_STRATEGY_BOT_SESSION_KEY) listener();
  };
  window.addEventListener(PAPER_STRATEGY_BOT_SESSION_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(PAPER_STRATEGY_BOT_SESSION_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}
