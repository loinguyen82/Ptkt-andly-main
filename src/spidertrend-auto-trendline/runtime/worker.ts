/// <reference lib="webworker" />
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.js";
import { analyzeTrendlineRuntime } from "@/features/analysis/trendlineRuntime";
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type === "PING") {
    self.postMessage({ type: "READY" } satisfies WorkerResponse);
    return;
  }
  try {
    const output = analyzeTrendlineRuntime({ input: req.input });
    const response: WorkerResponse = { type: "RESULT", generation: req.generation, output };
    self.postMessage(response);
  } catch (error) {
    const response: WorkerResponse = { type: "ERROR", generation: req.generation, message: error instanceof Error ? error.message : String(error) };
    self.postMessage(response);
  }
};
// Announced for controllers that attach their listener before this module
// finishes evaluating; others discover readiness by sending a PING.
self.postMessage({ type: "READY" } satisfies WorkerResponse);
