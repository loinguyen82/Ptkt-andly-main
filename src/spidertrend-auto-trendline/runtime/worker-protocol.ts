import type { EngineInput, EngineOutput } from "../types.js";
export type WorkerRequest =
  | { type: "PING" }
  | { type: "ANALYZE"; generation: number; input: EngineInput };
export type WorkerResponse =
  | { type: "READY" }
  | { type: "RESULT"; generation: number; output: EngineOutput }
  | { type: "ERROR"; generation: number; message: string };
