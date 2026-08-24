import { fingerprint } from "@/core/fingerprint";
import type { StrategyTesterResult } from "./strategyTester";

export const STRATEGY_TESTER_SESSION_EVENT = "spidertrade:strategy-tester-session";
const MAX_SESSION_COHORTS = 8;
const MAX_SESSION_MEMBERS = 80;

export interface StrategyTesterSessionRun {
  cohortKey: string;
  strategyConfigHash: string;
  requestedBars: number;
  testWindowPercent: number;
  symbol: string;
  timeframe: string;
  result: StrategyTesterResult;
  recordedAt: number;
}

export interface StrategyTesterSessionSnapshot {
  runs: readonly StrategyTesterSessionRun[];
  latestCohortKey?: string;
}

const runs = new Map<string, StrategyTesterSessionRun>();
let latestCohortKey: string | undefined;

function normalizedBars(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Strategy Tester session bars are invalid");
  return value;
}

function normalizedWindow(value: number): number {
  if (!Number.isFinite(value) || value <= 0 || value > 100) throw new Error("Strategy Tester session test window is invalid");
  return value;
}

function notify(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STRATEGY_TESTER_SESSION_EVENT));
}

function memberKey(cohortKey: string, symbol: string, timeframe: string): string {
  return `${cohortKey}\u0000${symbol}\u0000${timeframe}`;
}

function prune(): void {
  const ordered = [...runs.values()].sort((left, right) => right.recordedAt - left.recordedAt);
  const allowedCohorts = new Set<string>();
  for (const row of ordered) {
    if (allowedCohorts.has(row.cohortKey)) continue;
    if (allowedCohorts.size >= MAX_SESSION_COHORTS) break;
    allowedCohorts.add(row.cohortKey);
  }
  for (const [key, row] of runs) {
    if (!allowedCohorts.has(row.cohortKey)) runs.delete(key);
  }
  if (runs.size <= MAX_SESSION_MEMBERS) return;
  const keep = new Set(ordered.slice(0, MAX_SESSION_MEMBERS).map((row) => memberKey(row.cohortKey, row.symbol, row.timeframe)));
  for (const key of runs.keys()) {
    if (!keep.has(key)) runs.delete(key);
  }
}

export function strategyTesterCohortKey(input: {
  strategyConfigHash: string;
  requestedBars: number;
  testWindowPercent: number;
}): string {
  const strategyConfigHash = input.strategyConfigHash.trim();
  if (!strategyConfigHash) throw new Error("Strategy Tester session config hash is required");
  return fingerprint({
    version: 1,
    strategyConfigHash,
    requestedBars: normalizedBars(input.requestedBars),
    testWindowPercent: normalizedWindow(input.testWindowPercent),
  });
}

export function recordStrategyTesterSessionRun(input: {
  result: StrategyTesterResult;
  requestedBars: number;
  testWindowPercent: number;
  recordedAt?: number;
}): StrategyTesterSessionRun {
  const result = input.result;
  const symbol = result.symbol.trim().toUpperCase();
  const timeframe = result.timeframe.trim();
  if (!symbol || !timeframe || !result.strategyConfigHash.trim()) throw new Error("Strategy Tester session result provenance is invalid");
  const cohortKey = strategyTesterCohortKey({
    strategyConfigHash: result.strategyConfigHash,
    requestedBars: input.requestedBars,
    testWindowPercent: input.testWindowPercent,
  });
  const recordedAt = input.recordedAt ?? Date.now();
  if (!Number.isSafeInteger(recordedAt) || recordedAt < 0) throw new Error("Strategy Tester session timestamp is invalid");
  const row: StrategyTesterSessionRun = Object.freeze({
    cohortKey,
    strategyConfigHash: result.strategyConfigHash,
    requestedBars: input.requestedBars,
    testWindowPercent: input.testWindowPercent,
    symbol,
    timeframe,
    result,
    recordedAt,
  });
  runs.set(memberKey(cohortKey, symbol, timeframe), row);
  latestCohortKey = cohortKey;
  prune();
  notify();
  return row;
}

export function strategyTesterSessionSnapshot(): StrategyTesterSessionSnapshot {
  const snapshotRuns = [...runs.values()].sort((left, right) => right.recordedAt - left.recordedAt);
  return Object.freeze({
    runs: Object.freeze(snapshotRuns),
    latestCohortKey,
  });
}

export function clearStrategyTesterSessionCohort(cohortKey?: string): void {
  const target = cohortKey?.trim();
  if (!target) {
    runs.clear();
    latestCohortKey = undefined;
    notify();
    return;
  }
  for (const [key, row] of runs) {
    if (row.cohortKey === target) runs.delete(key);
  }
  if (latestCohortKey === target) {
    latestCohortKey = [...runs.values()].sort((left, right) => right.recordedAt - left.recordedAt)[0]?.cohortKey;
  }
  notify();
}
