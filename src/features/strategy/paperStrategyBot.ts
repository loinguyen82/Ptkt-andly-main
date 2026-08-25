import { fingerprint } from "@/core/fingerprint";
import {
  binanceIntervalByTimeframe,
  type Timeframe,
} from "@/data/tradingData";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { MarketSeriesSnapshot } from "@/features/market/market-data-store";
import {
  closeDemoPosition,
  placeDemoOrder,
  type DemoFuturesAccount,
  type DemoMarginMode,
} from "@/features/futures-demo/demoFuturesEngine";
import { strategyScriptCompatibleWithFourTabFacts } from "./fourTabStrategyFacts";
import { evaluateFourTabStrategyScript } from "./smartChecklistStrategy";
import {
  strategyScriptHash,
  validateStrategyScript,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "./strategyScript";

export type PaperStrategyBotDirection = "LONG" | "SHORT";
export type PaperStrategyBotPendingKind = "ENTRY" | "EXIT";
export type PaperStrategyBotEventType =
  | "ENTRY_SIGNAL"
  | "EXIT_SIGNAL"
  | "ENTRY_EXECUTED"
  | "EXIT_EXECUTED"
  | "MISSED_NEXT_OPEN"
  | "POSITION_ALREADY_CLOSED"
  | "ORDER_REJECTED";

export interface PaperStrategyBotConfig {
  name: string;
  symbol: string;
  timeframe: Timeframe;
  direction: PaperStrategyBotDirection;
  entryScript: StrategyScript;
  exitScript?: StrategyScript;
  marginMode: DemoMarginMode;
  leverage: number;
  margin: number;
}

export interface ArmedPaperStrategyBot {
  version: 1;
  id: string;
  name: string;
  symbol: string;
  apiSymbol: string;
  timeframe: Timeframe;
  direction: PaperStrategyBotDirection;
  entryScript: StrategyScript;
  entryScriptHash: string;
  exitScript?: StrategyScript;
  exitScriptHash?: string;
  marginMode: DemoMarginMode;
  leverage: number;
  margin: number;
  armedAtCutoff: number;
  configHash: string;
}

export interface PaperStrategyBotPendingAction {
  kind: PaperStrategyBotPendingKind;
  signalCutoff: number;
  evaluationId: string;
  factsHash: string;
  scriptHash: string;
  snapshotIds: string[];
}

export interface PaperStrategyBotRuntimeState {
  botId: string;
  configHash: string;
  lastEvaluatedCutoff: number;
  positionId?: string;
  pending?: PaperStrategyBotPendingAction;
}

export interface PaperStrategyBotEvent {
  id: string;
  type: PaperStrategyBotEventType;
  botId: string;
  configHash: string;
  symbol: string;
  timeframe: Timeframe;
  direction: PaperStrategyBotDirection;
  signalCutoff: number;
  evaluationId: string;
  factsHash: string;
  scriptHash: string;
  snapshotIds: string[];
  executionOpenTime?: number;
  executionPrice?: number;
  positionId?: string;
  detail?: string;
}

export interface ArmedPaperStrategyBotResult {
  bot: ArmedPaperStrategyBot;
  state: PaperStrategyBotRuntimeState;
  baseline: StrategyScriptEvaluation;
}

export interface PaperStrategyBotEvaluationResult {
  state: PaperStrategyBotRuntimeState;
  evaluation?: StrategyScriptEvaluation;
  event?: PaperStrategyBotEvent;
  waitingForExactClosedCandle: boolean;
}

export interface PaperStrategyBotExecutionResult {
  state: PaperStrategyBotRuntimeState;
  account: DemoFuturesAccount;
  event?: PaperStrategyBotEvent;
  waitingForNextOpen: boolean;
}

export interface ExactNextPrimaryOpen {
  openTime: number;
  open: number;
}

function normalizeDisplaySymbol(value: string): string {
  return value.trim().toUpperCase();
}

function apiSymbol(value: string): string {
  return value.replace(/[^a-z0-9]/giu, "").toUpperCase();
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

function positiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive finite number`);
}

function validateBotScript(script: StrategyScript, role: "entry" | "exit", direction: PaperStrategyBotDirection): void {
  const issues = validateStrategyScript(script);
  if (issues.length > 0) throw new Error(`Invalid paper bot ${role} script: ${issues.join(", ")}`);
  if (!strategyScriptCompatibleWithFourTabFacts(script)) {
    throw new Error(`Paper bot ${role} script must use protected Four-Tab facts only`);
  }
  if (role === "entry" && script.entrySide !== "BOTH" && script.entrySide !== direction) {
    throw new Error(`Paper bot entry script side ${script.entrySide} is incompatible with ${direction}`);
  }
}

function assertSeriesContext(bot: ArmedPaperStrategyBot, series: MarketSeriesSnapshot): void {
  if (
    series.key.apiSymbol !== bot.apiSymbol
    || series.key.interval !== binanceIntervalByTimeframe[bot.timeframe]
  ) {
    throw new Error("Paper bot market series does not match the armed symbol/timeframe");
  }
}

function assertRuntime(bot: ArmedPaperStrategyBot, state: PaperStrategyBotRuntimeState): void {
  if (state.botId !== bot.id || state.configHash !== bot.configHash) {
    throw new Error("Paper bot runtime does not match the armed definition");
  }
  if (strategyScriptHash(bot.entryScript) !== bot.entryScriptHash) {
    throw new Error("Paper bot entry script snapshot hash mismatch");
  }
  if (bot.exitScript) {
    if (!bot.exitScriptHash || strategyScriptHash(bot.exitScript) !== bot.exitScriptHash) {
      throw new Error("Paper bot exit script snapshot hash mismatch");
    }
  } else if (bot.exitScriptHash) {
    throw new Error("Paper bot exit script hash exists without a script snapshot");
  }
}

function exactClosedCandle(
  bot: ArmedPaperStrategyBot,
  snapshot: FourTabAnalysisSnapshot,
  series: MarketSeriesSnapshot,
) {
  if (
    normalizeDisplaySymbol(snapshot.symbol) !== bot.symbol
    || snapshot.primaryTimeframe !== bot.timeframe
  ) throw new Error("Paper bot Four-Tab snapshot does not match the armed context");
  assertSeriesContext(bot, series);
  if (!Number.isSafeInteger(snapshot.asOfCloseTime) || snapshot.asOfCloseTime <= 0) return undefined;
  return series.closed.find((candle) => (
    candle.isClosed === true
    && candle.closeTime === snapshot.asOfCloseTime
    && Number.isFinite(candle.close)
    && candle.close > 0
  ));
}

function botEvent(
  bot: ArmedPaperStrategyBot,
  type: PaperStrategyBotEventType,
  pending: PaperStrategyBotPendingAction,
  execution?: { openTime: number; open: number; positionId?: string; detail?: string },
): PaperStrategyBotEvent {
  const id = `paper-strategy-bot-event:${fingerprint({
    version: 1,
    botId: bot.id,
    type,
    signalCutoff: pending.signalCutoff,
    evaluationId: pending.evaluationId,
    executionOpenTime: execution?.openTime ?? null,
    positionId: execution?.positionId ?? null,
  })}`;
  return {
    id,
    type,
    botId: bot.id,
    configHash: bot.configHash,
    symbol: bot.symbol,
    timeframe: bot.timeframe,
    direction: bot.direction,
    signalCutoff: pending.signalCutoff,
    evaluationId: pending.evaluationId,
    factsHash: pending.factsHash,
    scriptHash: pending.scriptHash,
    snapshotIds: [...pending.snapshotIds],
    ...(execution ? {
      executionOpenTime: execution.openTime,
      executionPrice: execution.open,
      positionId: execution.positionId,
      detail: execution.detail,
    } : {}),
  };
}

function pendingFromEvaluation(kind: PaperStrategyBotPendingKind, evaluation: StrategyScriptEvaluation): PaperStrategyBotPendingAction {
  return {
    kind,
    signalCutoff: evaluation.context.candleCutoff,
    evaluationId: evaluation.evaluationId,
    factsHash: evaluation.factsHash,
    scriptHash: evaluation.scriptHash,
    snapshotIds: [...evaluation.context.snapshotIds],
  };
}

export function armPaperStrategyBot(
  config: PaperStrategyBotConfig,
  snapshot: FourTabAnalysisSnapshot,
  series: MarketSeriesSnapshot,
): ArmedPaperStrategyBotResult {
  const name = config.name.trim();
  const symbol = normalizeDisplaySymbol(config.symbol);
  const normalizedApiSymbol = apiSymbol(config.symbol);
  if (!name) throw new Error("Paper bot name is required");
  if (!symbol || !normalizedApiSymbol) throw new Error("Paper bot symbol is required");
  if (normalizeDisplaySymbol(snapshot.symbol) !== symbol || snapshot.primaryTimeframe !== config.timeframe) {
    throw new Error("Paper bot can only arm from the current Four-Tab symbol/timeframe");
  }
  if (!Number.isInteger(config.leverage) || config.leverage < 1 || config.leverage > 125) {
    throw new Error("Paper bot leverage must be an integer from 1 to 125");
  }
  positiveFinite(config.margin, "Paper bot margin");

  validateBotScript(config.entryScript, "entry", config.direction);
  if (config.exitScript) validateBotScript(config.exitScript, "exit", config.direction);
  const entryScript = cloneScript(config.entryScript);
  const exitScript = config.exitScript ? cloneScript(config.exitScript) : undefined;
  const entryScriptHash = strategyScriptHash(entryScript);
  const exitScriptHash = exitScript ? strategyScriptHash(exitScript) : undefined;
  const configHash = fingerprint({
    version: 1,
    symbol,
    apiSymbol: normalizedApiSymbol,
    timeframe: config.timeframe,
    direction: config.direction,
    entryScriptHash,
    exitScriptHash: exitScriptHash ?? null,
    marginMode: config.marginMode,
    leverage: config.leverage,
    margin: config.margin,
  });
  const bot: ArmedPaperStrategyBot = {
    version: 1,
    id: `paper-strategy-bot:${configHash}`,
    name,
    symbol,
    apiSymbol: normalizedApiSymbol,
    timeframe: config.timeframe,
    direction: config.direction,
    entryScript,
    entryScriptHash,
    exitScript,
    exitScriptHash,
    marginMode: config.marginMode,
    leverage: config.leverage,
    margin: config.margin,
    armedAtCutoff: snapshot.asOfCloseTime,
    configHash,
  };
  const candle = exactClosedCandle(bot, snapshot, series);
  if (!candle) throw new Error("Paper bot requires the exact closed primary candle when armed");
  const baseline = evaluateFourTabStrategyScript(entryScript, snapshot, candle.close);
  if (baseline.scriptHash !== entryScriptHash) throw new Error("Paper bot baseline changed entry script semantics");
  return {
    bot,
    baseline,
    state: {
      botId: bot.id,
      configHash,
      lastEvaluatedCutoff: snapshot.asOfCloseTime,
    },
  };
}

export function evaluatePaperStrategyBotAtClose(
  bot: ArmedPaperStrategyBot,
  state: PaperStrategyBotRuntimeState,
  snapshot: FourTabAnalysisSnapshot,
  series: MarketSeriesSnapshot,
  account: DemoFuturesAccount,
): PaperStrategyBotEvaluationResult {
  assertRuntime(bot, state);
  const candle = exactClosedCandle(bot, snapshot, series);
  if (!candle) return { state, waitingForExactClosedCandle: true };
  if (snapshot.asOfCloseTime <= state.lastEvaluatedCutoff) {
    return { state, waitingForExactClosedCandle: false };
  }
  if (state.pending) {
    // Do not consume later facts while an earlier signal still awaits its
    // exact next-bar open. This avoids silently skipping the execution bar.
    return { state, waitingForExactClosedCandle: false };
  }

  const ownedPositionExists = state.positionId
    ? account.positions.some((position) => position.id === state.positionId)
    : false;
  const reconciled: PaperStrategyBotRuntimeState = ownedPositionExists || !state.positionId
    ? state
    : { ...state, positionId: undefined };

  if (reconciled.positionId) {
    if (!bot.exitScript) {
      return {
        state: { ...reconciled, lastEvaluatedCutoff: snapshot.asOfCloseTime },
        waitingForExactClosedCandle: false,
      };
    }
    const evaluation = evaluateFourTabStrategyScript(bot.exitScript, snapshot, candle.close);
    if (evaluation.scriptHash !== bot.exitScriptHash) throw new Error("Paper bot exit evaluation changed script semantics");
    const next = { ...reconciled, lastEvaluatedCutoff: snapshot.asOfCloseTime };
    if (!evaluation.ready) return { state: next, evaluation, waitingForExactClosedCandle: false };
    const pending = pendingFromEvaluation("EXIT", evaluation);
    return {
      state: { ...next, pending },
      evaluation,
      event: botEvent(bot, "EXIT_SIGNAL", pending),
      waitingForExactClosedCandle: false,
    };
  }

  const evaluation = evaluateFourTabStrategyScript(bot.entryScript, snapshot, candle.close);
  if (evaluation.scriptHash !== bot.entryScriptHash) throw new Error("Paper bot entry evaluation changed script semantics");
  const next = { ...reconciled, lastEvaluatedCutoff: snapshot.asOfCloseTime };
  if (!evaluation.ready) return { state: next, evaluation, waitingForExactClosedCandle: false };
  const pending = pendingFromEvaluation("ENTRY", evaluation);
  return {
    state: { ...next, pending },
    evaluation,
    event: botEvent(bot, "ENTRY_SIGNAL", pending),
    waitingForExactClosedCandle: false,
  };
}

/**
 * Forward execution is allowed only while the exact next candle is still the
 * running primary candle. A later/closed candle is never used retroactively:
 * if the app missed the opening boundary, the signal is recorded as missed.
 */
export function exactNextPrimaryRunningOpen(
  signalCutoff: number,
  series: MarketSeriesSnapshot,
): ExactNextPrimaryOpen | undefined {
  if (!Number.isSafeInteger(signalCutoff) || signalCutoff <= 0) return undefined;
  const signal = series.closed.find((candle) => candle.isClosed === true && candle.closeTime === signalCutoff);
  if (!signal) return undefined;
  const expectedOpenTime = signal.closeTime + 1;
  const running = series.running;
  if (
    !running
    || running.isClosed === true
    || running.openTime !== expectedOpenTime
    || !Number.isFinite(running.open)
    || running.open <= 0
  ) return undefined;
  return { openTime: running.openTime, open: running.open };
}

function nextOpenWasMissed(signalCutoff: number, series: MarketSeriesSnapshot): boolean {
  const signal = series.closed.find((candle) => candle.isClosed === true && candle.closeTime === signalCutoff);
  if (!signal) return false;
  const expectedOpenTime = signal.closeTime + 1;
  if (series.closed.some((candle) => candle.openTime === expectedOpenTime)) return true;
  return Boolean(series.running && series.running.openTime > expectedOpenTime);
}

export function executePaperStrategyBotPendingAtNextOpen(
  bot: ArmedPaperStrategyBot,
  state: PaperStrategyBotRuntimeState,
  series: MarketSeriesSnapshot,
  account: DemoFuturesAccount,
): PaperStrategyBotExecutionResult {
  assertRuntime(bot, state);
  assertSeriesContext(bot, series);
  const pending = state.pending;
  if (!pending) return { state, account, waitingForNextOpen: false };

  const nextOpen = exactNextPrimaryRunningOpen(pending.signalCutoff, series);
  if (!nextOpen) {
    if (!nextOpenWasMissed(pending.signalCutoff, series)) {
      return { state, account, waitingForNextOpen: true };
    }
    return {
      state: { ...state, pending: undefined },
      account,
      event: botEvent(bot, "MISSED_NEXT_OPEN", pending, {
        openTime: pending.signalCutoff + 1,
        open: 0,
        detail: "Exact next primary candle open was no longer available as the running candle.",
      }),
      waitingForNextOpen: false,
    };
  }

  if (pending.kind === "ENTRY") {
    if (state.positionId && account.positions.some((position) => position.id === state.positionId)) {
      throw new Error("Paper bot cannot execute a second entry while its position is open");
    }
    try {
      const result = placeDemoOrder(account, {
        symbol: bot.apiSymbol,
        side: bot.direction,
        type: "MARKET",
        marginMode: bot.marginMode,
        leverage: bot.leverage,
        margin: bot.margin,
        markPrice: nextOpen.open,
        now: nextOpen.openTime,
      });
      const positionExists = result.status === "FILLED"
        && result.account.positions.some((position) => position.id === result.orderId);
      if (!positionExists) {
        return {
          state: { ...state, pending: undefined },
          account,
          event: botEvent(bot, "ORDER_REJECTED", pending, {
            ...nextOpen,
            detail: "Paper engine did not create the expected bot-owned position.",
          }),
          waitingForNextOpen: false,
        };
      }
      return {
        state: { ...state, pending: undefined, positionId: result.orderId },
        account: result.account,
        event: botEvent(bot, "ENTRY_EXECUTED", pending, { ...nextOpen, positionId: result.orderId }),
        waitingForNextOpen: false,
      };
    } catch (cause) {
      return {
        state: { ...state, pending: undefined },
        account,
        event: botEvent(bot, "ORDER_REJECTED", pending, {
          ...nextOpen,
          detail: cause instanceof Error ? cause.message : "Paper order rejected",
        }),
        waitingForNextOpen: false,
      };
    }
  }

  const positionId = state.positionId;
  const ownedPositionExists = positionId
    ? account.positions.some((position) => position.id === positionId)
    : false;
  if (!positionId || !ownedPositionExists) {
    return {
      state: { ...state, pending: undefined, positionId: undefined },
      account,
      event: botEvent(bot, "POSITION_ALREADY_CLOSED", pending, {
        ...nextOpen,
        detail: "The bot-owned position closed before the strategy exit could execute.",
      }),
      waitingForNextOpen: false,
    };
  }

  // The v1 demo trade schema has no dedicated STRATEGY close reason yet.
  // Preserve the engine's fee/margin/liquidation accounting through its
  // canonical close path; this bot event is the authoritative provenance that
  // the close came from a Strategy Script rather than a manual UI action.
  const closed = closeDemoPosition(account, positionId, nextOpen.open, "MANUAL", nextOpen.openTime);
  const stillOpen = closed.positions.some((position) => position.id === positionId);
  if (stillOpen) {
    return {
      state: { ...state, pending: undefined },
      account,
      event: botEvent(bot, "ORDER_REJECTED", pending, {
        ...nextOpen,
        positionId,
        detail: "Paper engine did not close the bot-owned position.",
      }),
      waitingForNextOpen: false,
    };
  }
  return {
    state: { ...state, pending: undefined, positionId: undefined },
    account: closed,
    event: botEvent(bot, "EXIT_EXECUTED", pending, { ...nextOpen, positionId }),
    waitingForNextOpen: false,
  };
}
