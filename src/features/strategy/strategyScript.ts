import { fingerprint } from "@/core/fingerprint";
import {
  evaluateChecklist,
  type ChecklistEvaluation,
  type StrategyCondition,
  type StrategyFacts,
} from "./ruleEngine";

export type StrategyScriptMode = "ALL" | "ANY" | "WEIGHTED";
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

export interface StrategyScriptEvaluation extends ChecklistEvaluation {
  scriptId: string;
  scriptHash: string;
  mode: StrategyScriptMode;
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
    })),
  };
}

export function validateStrategyScript(script: StrategyScript): string[] {
  const issues: string[] = [];
  const normalized = normalizedScript(script);

  if (!normalized.id) issues.push("SCRIPT_ID_REQUIRED");
  if (!normalized.name) issues.push("SCRIPT_NAME_REQUIRED");
  if (normalized.conditions.length === 0) issues.push("CONDITION_REQUIRED");

  const conditionIds = new Set<string>();
  for (const condition of normalized.conditions) {
    if (!condition.id) issues.push("CONDITION_ID_REQUIRED");
    if (!condition.label) issues.push(`CONDITION_LABEL_REQUIRED:${condition.id || "unknown"}`);
    if (!condition.fact) issues.push(`CONDITION_FACT_REQUIRED:${condition.id || "unknown"}`);
    if (condition.id && conditionIds.has(condition.id)) issues.push(`DUPLICATE_CONDITION_ID:${condition.id}`);
    if (condition.id) conditionIds.add(condition.id);
    if ((condition.weight ?? 1) < 0) issues.push(`INVALID_WEIGHT:${condition.id || "unknown"}`);
  }

  if (normalized.minScore !== undefined && (normalized.minScore < 0 || normalized.minScore > 1)) {
    issues.push("MIN_SCORE_OUT_OF_RANGE");
  }
  if (normalized.minCoverage !== undefined && (normalized.minCoverage < 0 || normalized.minCoverage > 1)) {
    issues.push("MIN_COVERAGE_OUT_OF_RANGE");
  }

  return issues;
}

export function strategyScriptHash(script: StrategyScript): string {
  const normalized = normalizedScript(script);
  return fingerprint({
    version: normalized.version,
    mode: normalized.mode,
    conditions: normalized.conditions,
    entrySide: normalized.entrySide,
    timeframePolicy: normalized.timeframePolicy,
    minScore: normalized.minScore ?? null,
    minCoverage: normalized.minCoverage ?? null,
  });
}

export function evaluateStrategyScript(script: StrategyScript, facts: StrategyFacts): StrategyScriptEvaluation {
  const issues = validateStrategyScript(script);
  if (issues.length > 0) throw new Error(`Invalid strategy script: ${issues.join(", ")}`);

  const normalized = normalizedScript(script);
  const base = evaluateChecklist(normalized.conditions, facts, {
    minScore: normalized.minScore ?? (normalized.mode === "ALL" ? 1 : normalized.mode === "ANY" ? 0 : 0.7),
    minCoverage: normalized.minCoverage ?? 0.6,
  });
  const knownItems = base.items.filter((item) => item.state !== "UNKNOWN");
  const passedItems = knownItems.filter((item) => item.state === "PASS");
  const requiredReady = base.blockingFailures.length === 0;
  const coverageReady = base.coverage >= (normalized.minCoverage ?? 0.6);

  const ready = normalized.mode === "ALL"
    ? requiredReady && coverageReady && knownItems.length > 0 && passedItems.length === knownItems.length
    : normalized.mode === "ANY"
      ? requiredReady && coverageReady && passedItems.length > 0
      : base.ready;

  return {
    ...base,
    ready,
    scriptId: normalized.id,
    scriptHash: strategyScriptHash(normalized),
    mode: normalized.mode,
  };
}
