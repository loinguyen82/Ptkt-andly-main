import { fingerprint } from "@/core/fingerprint";
import {
  evaluateChecklist,
  type ChecklistEvaluation,
  type FactValue,
  type StrategyCondition,
  type StrategyFacts,
} from "./ruleEngine";

export type StrategyScriptMode = "ALL" | "ANY" | "NONE" | "WEIGHTED";
export type StrategyEntrySide = "LONG" | "SHORT" | "BOTH";
export type StrategyTimeframePolicy = "PRIMARY" | "MULTI_TIMEFRAME";

export interface StrategyScriptV1 {
  version: 1;
  id: string;
  name: string;
  description?: string;
  mode: StrategyScriptMode;
  conditions: StrategyCondition[];
  entrySide: StrategyEntrySide;
  timeframePolicy: StrategyTimeframePolicy;
  minScore?: number;
  minCoverage?: number;
}

export type StrategyScript = StrategyScriptV1;

export interface StrategyEvaluationContext {
  symbol: string;
  timeframe: string;
  candleCutoff: number;
  snapshotIds?: string[];
}

/** Prior closed fact frames only; the current frame stays in the `facts` argument. */
export interface StrategyFactHistoryFrame {
  timeframe: string;
  candleCutoff: number;
  facts: StrategyFacts;
  snapshotIds?: string[];
}

export interface StrategyScriptEvaluation extends ChecklistEvaluation {
  scriptId: string;
  scriptHash: string;
  mode: StrategyScriptMode;
  context: {
    symbol: string;
    timeframe: string;
    candleCutoff: number;
    snapshotIds: string[];
  };
  factsHash: string;
  evaluationId: string;
}

function normalizedScript(script: StrategyScript): StrategyScript {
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
      timeframe: condition.timeframe?.trim() || undefined,
    })),
  };
}

function normalizedContext(context: StrategyEvaluationContext) {
  return {
    symbol: context.symbol.trim().toUpperCase(),
    timeframe: context.timeframe.trim(),
    candleCutoff: context.candleCutoff,
    snapshotIds: [...new Set(context.snapshotIds ?? [])].sort(),
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateCondition(condition: StrategyCondition): string[] {
  const issues: string[] = [];
  const prefix = condition.id || "unknown";

  if (!condition.id) issues.push("CONDITION_ID_REQUIRED");
  if (!condition.label) issues.push(`CONDITION_LABEL_REQUIRED:${prefix}`);
  if (!condition.fact) issues.push(`CONDITION_FACT_REQUIRED:${prefix}`);
  if (condition.timeframe !== undefined && !condition.timeframe.trim()) issues.push(`INVALID_TIMEFRAME:${prefix}`);
  if (condition.candlesAgo !== undefined && (!Number.isSafeInteger(condition.candlesAgo) || condition.candlesAgo < 0)) {
    issues.push(`INVALID_CANDLES_AGO:${prefix}`);
  }
  if ((condition.weight ?? 1) < 0 || !Number.isFinite(condition.weight ?? 1)) {
    issues.push(`INVALID_WEIGHT:${prefix}`);
  }

  if (["GT", "GTE", "LT", "LTE"].includes(condition.operator)) {
    if (!isFiniteNumber(condition.value)) issues.push(`NUMERIC_VALUE_REQUIRED:${prefix}`);
  } else if (condition.operator === "BETWEEN") {
    if (!isFiniteNumber(condition.value) || !isFiniteNumber(condition.max)) {
      issues.push(`RANGE_REQUIRED:${prefix}`);
    } else if (condition.value > condition.max) {
      issues.push(`INVALID_RANGE:${prefix}`);
    }
  } else if (condition.operator === "EQ" || condition.operator === "NEQ") {
    if (condition.value === undefined) issues.push(`VALUE_REQUIRED:${prefix}`);
  } else if (condition.operator === "IN") {
    if (!condition.values?.length) issues.push(`VALUES_REQUIRED:${prefix}`);
  }

  return issues;
}

export function validateStrategyScript(script: StrategyScript): string[] {
  const issues: string[] = [];
  const normalized = normalizedScript(script);

  if (!normalized.id) issues.push("SCRIPT_ID_REQUIRED");
  if (!normalized.name) issues.push("SCRIPT_NAME_REQUIRED");
  if (normalized.conditions.length === 0) issues.push("CONDITION_REQUIRED");

  const conditionIds = new Set<string>();
  for (const condition of normalized.conditions) {
    issues.push(...validateCondition(condition));
    if (condition.id && conditionIds.has(condition.id)) issues.push(`DUPLICATE_CONDITION_ID:${condition.id}`);
    if (condition.id) conditionIds.add(condition.id);
  }

  if (normalized.minScore !== undefined && (!isFiniteNumber(normalized.minScore) || normalized.minScore < 0 || normalized.minScore > 1)) {
    issues.push("MIN_SCORE_OUT_OF_RANGE");
  }
  if (normalized.minCoverage !== undefined && (!isFiniteNumber(normalized.minCoverage) || normalized.minCoverage < 0 || normalized.minCoverage > 1)) {
    issues.push("MIN_COVERAGE_OUT_OF_RANGE");
  }

  return issues;
}

export function validateStrategyEvaluationContext(context: StrategyEvaluationContext): string[] {
  const normalized = normalizedContext(context);
  const issues: string[] = [];
  if (!normalized.symbol) issues.push("SYMBOL_REQUIRED");
  if (!normalized.timeframe) issues.push("TIMEFRAME_REQUIRED");
  if (!Number.isSafeInteger(normalized.candleCutoff) || normalized.candleCutoff <= 0) issues.push("INVALID_CANDLE_CUTOFF");
  if (normalized.snapshotIds.some((snapshotId) => !snapshotId.trim())) issues.push("INVALID_SNAPSHOT_ID");
  return issues;
}

export function strategyScriptHash(script: StrategyScript): string {
  const normalized = normalizedScript(script);
  return fingerprint({
    version: normalized.version,
    mode: normalized.mode,
    conditions: normalized.conditions.map((condition) => ({
      id: condition.id,
      fact: condition.fact,
      timeframe: condition.timeframe ?? null,
      operator: condition.operator,
      value: condition.value,
      max: condition.max,
      values: condition.values,
      weight: condition.weight ?? 1,
      required: condition.required ?? false,
      ...(condition.candlesAgo && condition.candlesAgo > 0 ? { candlesAgo: condition.candlesAgo } : {}),
    })),
    entrySide: normalized.entrySide,
    timeframePolicy: normalized.timeframePolicy,
    minScore: normalized.minScore ?? null,
    minCoverage: normalized.minCoverage ?? null,
  });
}

export function maxStrategyCandlesAgo(script: StrategyScript): number {
  return script.conditions.reduce((maximum, condition) => Math.max(maximum, condition.candlesAgo ?? 0), 0);
}

function conditionFactKey(condition: StrategyCondition): string {
  const timeframe = condition.timeframe?.trim();
  return timeframe ? `${timeframe}:${condition.fact}` : condition.fact;
}

function isBoundaryLifecycleFactKey(key: string): boolean {
  return key.startsWith("boundary.") || key.includes(":boundary.");
}

function factsForEvaluationHash(script: StrategyScript, facts: StrategyFacts): StrategyFacts {
  const referenced = new Set(script.conditions.filter((condition) => (condition.candlesAgo ?? 0) === 0).map(conditionFactKey));
  return Object.fromEntries(
    Object.entries(facts).filter(([key]) => !isBoundaryLifecycleFactKey(key) || referenced.has(key)),
  );
}

interface HistoricalResolution {
  value: FactValue;
  frame?: StrategyFactHistoryFrame;
}

function normalizeHistory(history: readonly StrategyFactHistoryFrame[], currentCutoff: number): StrategyFactHistoryFrame[] {
  const identities = new Set<string>();
  const normalized = history.map((frame) => ({
    timeframe: frame.timeframe.trim(),
    candleCutoff: frame.candleCutoff,
    facts: frame.facts,
    snapshotIds: [...new Set(frame.snapshotIds ?? [])].map((id) => id.trim()).filter(Boolean).sort(),
  }));
  for (const frame of normalized) {
    if (!frame.timeframe || !Number.isSafeInteger(frame.candleCutoff) || frame.candleCutoff <= 0 || frame.candleCutoff >= currentCutoff) {
      throw new Error("Invalid strategy fact history frame");
    }
    const identity = `${frame.timeframe}:${frame.candleCutoff}`;
    if (identities.has(identity)) throw new Error("Duplicate strategy fact history frame");
    identities.add(identity);
  }
  return normalized.sort((left, right) => left.timeframe.localeCompare(right.timeframe) || left.candleCutoff - right.candleCutoff);
}

function resolveHistoricalFact(
  condition: StrategyCondition,
  defaultFactKey: string,
  currentTimeframe: string,
  history: readonly StrategyFactHistoryFrame[],
): HistoricalResolution {
  const candlesAgo = condition.candlesAgo ?? 0;
  if (candlesAgo <= 0) return { value: undefined };
  const timeframe = condition.timeframe?.trim() || currentTimeframe;
  const frames = history.filter((frame) => frame.timeframe === timeframe);
  const frame = frames.at(-candlesAgo);
  if (!frame) return { value: undefined };
  const scoped = frame.facts[defaultFactKey];
  return { value: scoped !== undefined ? scoped : frame.facts[condition.fact], frame };
}

export function evaluateStrategyScript(
  script: StrategyScript,
  facts: StrategyFacts,
  evaluationContext: StrategyEvaluationContext,
  history: readonly StrategyFactHistoryFrame[] = [],
): StrategyScriptEvaluation {
  const scriptIssues = validateStrategyScript(script);
  if (scriptIssues.length > 0) throw new Error(`Invalid strategy script: ${scriptIssues.join(", ")}`);

  const contextIssues = validateStrategyEvaluationContext(evaluationContext);
  if (contextIssues.length > 0) throw new Error(`Invalid strategy evaluation context: ${contextIssues.join(", ")}`);

  const normalized = normalizedScript(script);
  const baseContext = normalizedContext(evaluationContext);
  const normalizedHistory = normalizeHistory(history, baseContext.candleCutoff);
  const historicalByCondition = new Map<string, HistoricalResolution>();
  for (const condition of normalized.conditions) {
    if ((condition.candlesAgo ?? 0) <= 0) continue;
    historicalByCondition.set(condition.id, resolveHistoricalFact(condition, conditionFactKey(condition), baseContext.timeframe, normalizedHistory));
  }
  const referencedHistoricalSnapshotIds = [...historicalByCondition.values()].flatMap((resolution) => resolution.frame?.snapshotIds ?? []);
  const context = {
    ...baseContext,
    snapshotIds: [...new Set([...baseContext.snapshotIds, ...referencedHistoricalSnapshotIds])].sort(),
  };
  const minCoverage = normalized.minCoverage ?? 0.6;
  const base = evaluateChecklist(normalized.conditions, facts, {
    minScore: normalized.minScore ?? (normalized.mode === "ALL" ? 1 : normalized.mode === "WEIGHTED" ? 0.7 : 0),
    minCoverage,
    resolveFact: (condition, defaultFactKey) => (condition.candlesAgo ?? 0) > 0
      ? historicalByCondition.get(condition.id)?.value
      : facts[defaultFactKey],
  });
  const passedItems = base.items.filter((item) => item.state === "PASS");
  const requiredReady = base.blockingFailures.length === 0;
  const coverageReady = base.coverage >= minCoverage;

  const ready = normalized.mode === "ALL"
    ? base.items.length > 0 && base.items.every((item) => item.state === "PASS")
    : normalized.mode === "ANY"
      ? requiredReady && coverageReady && passedItems.length > 0
      : normalized.mode === "NONE"
        ? coverageReady && base.items.length > 0 && base.items.every((item) => item.state === "FAIL")
        : base.ready;

  const scriptHash = strategyScriptHash(normalized);
  const offsetWitnesses = normalized.conditions.flatMap((condition) => {
    const candlesAgo = condition.candlesAgo ?? 0;
    if (candlesAgo <= 0) return [];
    const resolution = historicalByCondition.get(condition.id);
    return [{
      conditionId: condition.id,
      fact: condition.fact,
      timeframe: condition.timeframe?.trim() || baseContext.timeframe,
      candlesAgo,
      candleCutoff: resolution?.frame?.candleCutoff ?? null,
      value: resolution?.value ?? null,
    }];
  });
  const currentFactsForHash = factsForEvaluationHash(normalized, facts);
  const factsHash = offsetWitnesses.length > 0
    ? fingerprint({ current: currentFactsForHash, offsets: offsetWitnesses })
    : fingerprint(currentFactsForHash);
  const evaluationId = fingerprint({ scriptHash, factsHash, context });

  return {
    ...base,
    ready,
    scriptId: normalized.id,
    scriptHash,
    mode: normalized.mode,
    context,
    factsHash,
    evaluationId,
  };
}