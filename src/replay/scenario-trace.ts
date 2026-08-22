import { isFiniteCandle, type Candle } from "@/core/types";
import type { ScenarioState } from "@/integration/scenario-engine-v2";
import type { ScenarioOutcome } from "./replay-runner";
export interface ScenarioTracePoint { closeTime: number; state: ScenarioState; close: number; }
export interface ScenarioReplayTrace { scenarioId: string; points: readonly ScenarioTracePoint[]; outcome?: ScenarioOutcome; }
export class ScenarioTraceRecorder { private readonly points: ScenarioTracePoint[] = []; constructor(private readonly scenarioId: string) { if (!scenarioId.trim()) throw new Error("Replay scenarioId is required"); } record(candle: Candle, state: ScenarioState): void { if (!candle.closed || !isFiniteCandle(candle) || (this.points.at(-1)?.closeTime ?? -Infinity) >= candle.closeTime) throw new Error("Invalid replay trace sequence"); this.points.push({ closeTime: candle.closeTime, state, close: candle.close }); } finish(outcome?: ScenarioOutcome): ScenarioReplayTrace { return { scenarioId: this.scenarioId, points: [...this.points], outcome: outcome ? { ...outcome } : undefined }; } }
