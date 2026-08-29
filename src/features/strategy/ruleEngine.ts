export type RuleState = "PASS" | "FAIL" | "UNKNOWN";

export type RuleOperator =
  | "GT"
  | "GTE"
  | "LT"
  | "LTE"
  | "EQ"
  | "NEQ"
  | "BETWEEN"
  | "IN";

export type FactValue = number | string | boolean | null | undefined;
export type StrategyFacts = Record<string, FactValue>;

export interface StrategyCondition {
  id: string;
  label: string;
  fact: string;
  operator: RuleOperator;
  value?: number | string | boolean;
  max?: number;
  values?: Array<number | string | boolean>;
  weight?: number;
  required?: boolean;
  detail?: string;
  /**
   * Optional timeframe scope. When present, the evaluator reads the fact from
   * `${timeframe}:${fact}`. Existing unscoped Strategy Scripts remain fully
   * backward compatible.
   */
  timeframe?: string;
  /** Number of closed candles before the current fact frame. Zero/current is the default. */
  candlesAgo?: number;
}

export interface RuleEvaluation {
  condition: StrategyCondition;
  actual: FactValue;
  state: RuleState;
}

export interface ChecklistEvaluation {
  items: RuleEvaluation[];
  score: number;
  coverage: number;
  ready: boolean;
  passed: number;
  failed: number;
  unknown: number;
  blockingFailures: string[];
}

export type StrategyFactResolver = (condition: StrategyCondition, defaultFactKey: string) => FactValue;

function isComparableNumber(value: FactValue): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isComparableScalar(value: FactValue): value is number | string | boolean {
  return typeof value === "string"
    || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value));
}

function compare(condition: StrategyCondition, actual: FactValue): RuleState {
  if (actual === undefined || actual === null) return "UNKNOWN";

  switch (condition.operator) {
    case "GT":
      return isComparableNumber(actual) && typeof condition.value === "number" && Number.isFinite(condition.value)
        ? actual > condition.value ? "PASS" : "FAIL"
        : "UNKNOWN";
    case "GTE":
      return isComparableNumber(actual) && typeof condition.value === "number" && Number.isFinite(condition.value)
        ? actual >= condition.value ? "PASS" : "FAIL"
        : "UNKNOWN";
    case "LT":
      return isComparableNumber(actual) && typeof condition.value === "number" && Number.isFinite(condition.value)
        ? actual < condition.value ? "PASS" : "FAIL"
        : "UNKNOWN";
    case "LTE":
      return isComparableNumber(actual) && typeof condition.value === "number" && Number.isFinite(condition.value)
        ? actual <= condition.value ? "PASS" : "FAIL"
        : "UNKNOWN";
    case "BETWEEN":
      return isComparableNumber(actual)
        && typeof condition.value === "number"
        && Number.isFinite(condition.value)
        && typeof condition.max === "number"
        && Number.isFinite(condition.max)
        ? actual >= condition.value && actual <= condition.max ? "PASS" : "FAIL"
        : "UNKNOWN";
    case "EQ":
      return condition.value === undefined ? "UNKNOWN" : actual === condition.value ? "PASS" : "FAIL";
    case "NEQ":
      return condition.value === undefined ? "UNKNOWN" : actual !== condition.value ? "PASS" : "FAIL";
    case "IN":
      return condition.values?.length && isComparableScalar(actual)
        ? condition.values.includes(actual) ? "PASS" : "FAIL"
        : "UNKNOWN";
  }
}

export function strategyConditionFactKey(condition: StrategyCondition): string {
  const timeframe = condition.timeframe?.trim();
  return timeframe ? `${timeframe}:${condition.fact}` : condition.fact;
}

export function evaluateCondition(
  condition: StrategyCondition,
  facts: StrategyFacts,
  resolveFact?: StrategyFactResolver,
): RuleEvaluation {
  const key = strategyConditionFactKey(condition);
  const actual = resolveFact ? resolveFact(condition, key) : facts[key];
  return {
    condition,
    actual,
    state: compare(condition, actual),
  };
}

export function evaluateChecklist(
  conditions: StrategyCondition[],
  facts: StrategyFacts,
  options: { minScore?: number; minCoverage?: number; resolveFact?: StrategyFactResolver } = {},
): ChecklistEvaluation {
  const items = conditions.map((condition) => evaluateCondition(condition, facts, options.resolveFact));
  const totalWeight = conditions.reduce((sum, condition) => sum + Math.max(condition.weight ?? 1, 0), 0);
  const knownWeight = items.reduce(
    (sum, item) => item.state === "UNKNOWN" ? sum : sum + Math.max(item.condition.weight ?? 1, 0),
    0,
  );
  const passedWeight = items.reduce(
    (sum, item) => item.state === "PASS" ? sum + Math.max(item.condition.weight ?? 1, 0) : sum,
    0,
  );
  const blockingFailures = items
    .filter((item) => item.condition.required && item.state !== "PASS")
    .map((item) => item.condition.id);
  const score = knownWeight > 0 ? passedWeight / knownWeight : 0;
  const coverage = totalWeight > 0 ? knownWeight / totalWeight : 0;
  const minScore = options.minScore ?? 0.7;
  const minCoverage = options.minCoverage ?? 0.6;

  return {
    items,
    score,
    coverage,
    ready: blockingFailures.length === 0 && score >= minScore && coverage >= minCoverage,
    passed: items.filter((item) => item.state === "PASS").length,
    failed: items.filter((item) => item.state === "FAIL").length,
    unknown: items.filter((item) => item.state === "UNKNOWN").length,
    blockingFailures,
  };
}