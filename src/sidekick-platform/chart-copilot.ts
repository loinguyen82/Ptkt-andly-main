import type { SidekickEngineContext, SidekickWorkspaceContext } from "../sidekick/workspace-context";
import type { SidekickStructuredResponse } from "./types";

type CopilotLevel = NonNullable<SidekickStructuredResponse["levels"]>[number];

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

function zone(price: number, label: string, type: CopilotLevel["type"], evidenceIds: readonly string[], width = 0): CopilotLevel {
  const half = Math.max(0, width);
  return { type, low: Math.max(Number.MIN_VALUE, price - half), high: price + half, label, evidenceIds };
}

function classify(price: number, currentPrice: number, support: CopilotLevel["type"] = "SUPPORT"): CopilotLevel["type"] {
  return price < currentPrice ? support : "RESISTANCE";
}

function sourceWidth(workspace: SidekickWorkspaceContext): number {
  const atr = workspace.indicators?.atr14;
  return finite(atr) ? atr * 0.12 : workspace.market.currentPrice * 0.00035;
}

function addPivotLevels(levels: CopilotLevel[], engine: SidekickEngineContext, current: number, width: number): void {
  if (!engine.pivot) return;
  const pivot = engine.pivot;
  const entries: readonly [keyof typeof pivot, string][] = [
    ["s3", "Pivot S3"], ["s2", "Pivot S2"], ["s1", "Pivot S1"], ["p", "Pivot P"],
    ["r1", "Pivot R1"], ["r2", "Pivot R2"], ["r3", "Pivot R3"],
  ];
  for (const [key, label] of entries) {
    const price = pivot[key];
    if (!finite(price)) continue;
    const type = key === "p" ? classify(price, current) : key.startsWith("s") ? "SUPPORT" : "RESISTANCE";
    levels.push(zone(price, label, type, ["engine.pivot"], width));
  }
}

function addTrendlines(levels: CopilotLevel[], engine: SidekickEngineContext, width: number): void {
  for (const line of engine.trendlines ?? []) {
    if (!finite(line.price)) continue;
    const lower = /LOW|SUPPORT|BULL/iu.test(line.side);
    levels.push(zone(line.price, `Trendline ${lower ? "support" : "resistance"}`, lower ? "SUPPORT" : "RESISTANCE", ["engine.trendlines"], width));
  }
}

function addFibLevels(levels: CopilotLevel[], engine: SidekickEngineContext, current: number, width: number): void {
  for (const level of engine.fibonacci?.levels ?? []) {
    if (!finite(level.price)) continue;
    const role = level.role.replace(/[_-]/gu, " ").toLowerCase();
    const type = /target|extension/iu.test(role) ? "TARGET" : classify(level.price, current);
    levels.push(zone(level.price, `Fibonacci ${level.ratio}`, type, ["engine.fibonacci"], width));
  }
}

function addIchimokuLevels(levels: CopilotLevel[], engine: SidekickEngineContext, current: number, width: number): void {
  for (const target of engine.ichimokuEngine?.targets ?? []) {
    if (!finite(target.low) || !finite(target.high)) continue;
    levels.push({ type: target.direction === "BEARISH" ? "SUPPORT" : "TARGET", low: Math.min(target.low, target.high), high: Math.max(target.low, target.high), label: `Ichimoku target ${target.rank}`, evidenceIds: ["engine.ichimoku"] });
  }
  for (const invalidation of engine.ichimokuEngine?.invalidations ?? []) {
    if (!finite(invalidation.price)) continue;
    levels.push(zone(invalidation.price, `Ichimoku invalidation ${invalidation.type}`, "INVALIDATION", ["engine.ichimoku"], width));
  }
  const cloud = engine.ichimokuEngine?.targets?.[0];
  if (cloud && finite(cloud.low) && finite(cloud.high) && cloud.low <= current && cloud.high >= current) {
    levels.push({ type: "SUPPORT", low: cloud.low, high: cloud.high, label: "Ichimoku reaction cloud", evidenceIds: ["engine.ichimoku"] });
  }
}

function addVolumeLevels(levels: CopilotLevel[], engine: SidekickEngineContext, current: number): void {
  const poc = engine.volume?.poc;
  if (poc && finite(poc.low) && finite(poc.high)) levels.push({ type: classify((poc.low + poc.high) / 2, current), low: Math.min(poc.low, poc.high), high: Math.max(poc.low, poc.high), label: "Volume POC", evidenceIds: ["engine.volume"] });
  for (const liquidity of engine.volume?.liquidityZones ?? []) {
    if (!finite(liquidity.low) || !finite(liquidity.high)) continue;
    levels.push({ type: classify((liquidity.low + liquidity.high) / 2, current), low: Math.min(liquidity.low, liquidity.high), high: Math.max(liquidity.low, liquidity.high), label: "Liquidity zone", evidenceIds: ["engine.volume"] });
  }
}

/**
 * Turns the deterministic engine snapshot into bounded, auditable chart levels.
 * This is intentionally independent from the LLM: a model can explain these
 * levels, but it cannot invent their prices.
 */
export function deriveChartCopilotLevels(workspace: SidekickWorkspaceContext): readonly CopilotLevel[] {
  const engine = workspace.engine;
  if (!engine) return [];
  const current = workspace.market.currentPrice;
  const width = sourceWidth(workspace);
  const levels: CopilotLevel[] = [];
  addPivotLevels(levels, engine, current, width);
  addTrendlines(levels, engine, width);
  addFibLevels(levels, engine, current, width);
  addIchimokuLevels(levels, engine, current, width);
  addVolumeLevels(levels, engine, current);
  const deduped = new Map<string, CopilotLevel>();
  for (const level of levels) {
    if (![level.low, level.high].every(finite)) continue;
    // Keep confluence from different engines visible. Two engines can point to
    // the same price; collapsing them would hide exactly the agreement the AI
    // should explain.
    const key = `${level.type}:${level.label ?? "level"}:${Math.round(((level.low + level.high) / 2) / Math.max(width, 1e-8))}`;
    if (!deduped.has(key)) deduped.set(key, level);
  }
  return [...deduped.values()]
    .sort((left, right) => Math.abs((left.low + left.high) / 2 - current) - Math.abs((right.low + right.high) / 2 - current))
    .slice(0, 18);
}

function normalizedQuestion(message: string): string {
  return message.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/đ/gu, "d").toLowerCase();
}

/** Selects a level only when the user explicitly asks to mark/show it. */
export function selectChartCopilotActionLevel(workspace: SidekickWorkspaceContext, message: string): CopilotLevel | null {
  const text = normalizedQuestion(message);
  if (!/(?:danh dau|hien thi|show|highlight|focus|ve|vẽ|danh dấu)/u.test(text)) return null;
  const levels = deriveChartCopilotLevels(workspace);
  if (!levels.length) return null;
  const source = /(?:fib|fibonacci)/u.test(text)
    ? "engine.fibonacci"
    : /(?:ichimoku|kumo|tenkan|kijun|chikou)/u.test(text)
      ? "engine.ichimoku"
      : /(?:pivot)/u.test(text)
        ? "engine.pivot"
        : /(?:trendline|trend line|duong xu huong)/u.test(text)
          ? "engine.trendlines"
          : /(?:volume|poc|thanh khoan|liquidity)/u.test(text)
            ? "engine.volume"
            : undefined;
  const preferred = /(?:khang cu|resistance|canh ban|ban|pivot r|trendline tren)/u.test(text)
    ? "RESISTANCE"
    : /(?:ho tro|support|canh mua|mua|pivot s|trendline duoi)/u.test(text)
      ? "SUPPORT"
      : /(?:invalidation|vo hieu|cat lo|stop)/u.test(text)
        ? "INVALIDATION"
        : /(?:target|muc tieu|fib|fibonacci|ichimoku)/u.test(text)
          ? undefined
          : undefined;
  const candidates = source ? levels.filter((level) => level.evidenceIds.includes(source)) : levels;
  return (preferred ? candidates.find((level) => level.type === preferred) : undefined) ?? candidates[0] ?? levels[0];
}
