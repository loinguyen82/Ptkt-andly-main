import type { EngineInput, EngineOutput } from "../types.js";
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.js";

export interface AutoTrendlineWorkerControllerOptions {
  /** Maximum time allowed for the module worker to answer a PING. */
  handshakeTimeoutMs?: number;
  /** PING cadence while the module worker is still evaluating. */
  pingIntervalMs?: number;
}

type ControllerState = "STARTING" | "READY" | "FAILED" | "DISPOSED";

interface PendingAnalysis {
  resolve: (value: EngineOutput | null) => void;
  reject: (reason?: unknown) => void;
}

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 4_000;
const DEFAULT_PING_INTERVAL_MS = 100;

function asError(reason: unknown, fallback: string): Error {
  if (reason instanceof Error) return reason;
  return new Error(typeof reason === "string" && reason ? reason : fallback);
}

/**
 * Owns the lifecycle of the auto-trendline module worker.
 *
 * Only one analysis is relevant to a chart at a time. Starting a newer
 * generation therefore resolves every older call with `null`; callers never
 * remain blocked waiting for a stale worker response.
 */
export class AutoTrendlineWorkerController {
  private generation = 0;
  private state: ControllerState = "STARTING";
  private failure: Error | undefined;
  private readonly pending = new Map<number, PendingAnalysis>();
  private readonly ready: Promise<void>;
  private resolveReady!: () => void;
  private rejectReady!: (reason?: unknown) => void;
  private pingTimer: ReturnType<typeof globalThis.setInterval> | undefined;
  private handshakeTimer: ReturnType<typeof globalThis.setTimeout> | undefined;

  private readonly onMessage = (event: MessageEvent<WorkerResponse>): void => {
    const message = event.data;
    if (!message || typeof message !== "object" || !("type" in message)) return;

    if (message.type === "READY") {
      this.markReady();
      return;
    }

    if (!("generation" in message) || typeof message.generation !== "number") return;
    const pending = this.pending.get(message.generation);
    if (!pending) return;

    this.pending.delete(message.generation);
    if (message.generation !== this.generation) {
      pending.resolve(null);
      return;
    }

    if (message.type === "ERROR") {
      pending.reject(new Error(message.message || "AUTO_TRENDLINE_ANALYSIS_FAILED"));
      return;
    }
    if (message.type === "RESULT") pending.resolve(message.output);
  };

  private readonly onError = (event: ErrorEvent): void => {
    this.fail(new Error(event.message || "AUTO_TRENDLINE_WORKER_FAILED"));
  };

  private readonly onMessageError = (): void => {
    this.fail(new Error("AUTO_TRENDLINE_WORKER_MESSAGE_FAILED"));
  };

  constructor(
    private readonly worker: Worker,
    options: AutoTrendlineWorkerControllerOptions = {},
  ) {
    const handshakeTimeoutMs = Math.max(1, options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS);
    const pingIntervalMs = Math.max(1, options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS);

    this.ready = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    // A controller may be disposed before anyone calls analyze(). Keep that
    // valid lifecycle from producing an unhandled rejection.
    void this.ready.catch(() => undefined);

    this.worker.addEventListener("message", this.onMessage);
    this.worker.addEventListener("error", this.onError);
    this.worker.addEventListener("messageerror", this.onMessageError);

    this.sendPing();
    if (this.state === "STARTING") {
      this.pingTimer = globalThis.setInterval(() => this.sendPing(), pingIntervalMs);
      this.handshakeTimer = globalThis.setTimeout(() => {
        this.fail(new Error("AUTO_TRENDLINE_WORKER_READY_TIMEOUT"));
      }, handshakeTimeoutMs);
    }
  }

  analyze(input: EngineInput): Promise<EngineOutput | null> {
    if (this.state === "DISPOSED") {
      return Promise.reject(new Error("AUTO_TRENDLINE_WORKER_DISPOSED"));
    }
    if (this.state === "FAILED") {
      return Promise.reject(this.failure ?? new Error("AUTO_TRENDLINE_WORKER_FAILED"));
    }

    const generation = ++this.generation;
    this.resolvePendingAsStale();

    return new Promise<EngineOutput | null>((resolve, reject) => {
      this.pending.set(generation, { resolve, reject });
      void this.ready.then(() => {
        const pending = this.pending.get(generation);
        if (!pending) return;
        if (this.state !== "READY" || generation !== this.generation) {
          this.pending.delete(generation);
          pending.resolve(null);
          return;
        }

        const request: WorkerRequest = { type: "ANALYZE", generation, input };
        try {
          this.worker.postMessage(request);
        } catch (error) {
          this.fail(asError(error, "AUTO_TRENDLINE_WORKER_POST_FAILED"));
        }
      }).catch((error: unknown) => {
        const pending = this.pending.get(generation);
        if (!pending) return;
        this.pending.delete(generation);
        pending.reject(asError(error, "AUTO_TRENDLINE_WORKER_FAILED"));
      });
    });
  }

  cancel(): void {
    if (this.state === "DISPOSED") return;
    this.generation += 1;
    this.resolvePendingAsStale();
  }

  dispose(): void {
    if (this.state === "DISPOSED") return;
    this.cancel();
    this.state = "DISPOSED";
    this.clearHandshakeTimers();
    this.rejectReady(new Error("AUTO_TRENDLINE_WORKER_DISPOSED"));
    this.worker.removeEventListener("message", this.onMessage);
    this.worker.removeEventListener("error", this.onError);
    this.worker.removeEventListener("messageerror", this.onMessageError);
    this.worker.terminate();
  }

  private sendPing(): void {
    if (this.state !== "STARTING") return;
    try {
      this.worker.postMessage({ type: "PING" } satisfies WorkerRequest);
    } catch (error) {
      this.fail(asError(error, "AUTO_TRENDLINE_WORKER_PING_FAILED"));
    }
  }

  private markReady(): void {
    if (this.state !== "STARTING") return;
    this.state = "READY";
    this.clearHandshakeTimers();
    this.resolveReady();
  }

  private fail(error: Error): void {
    if (this.state === "FAILED" || this.state === "DISPOSED") return;
    this.state = "FAILED";
    this.failure = error;
    this.clearHandshakeTimers();
    this.rejectReady(error);
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  private resolvePendingAsStale(): void {
    for (const pending of this.pending.values()) pending.resolve(null);
    this.pending.clear();
  }

  private clearHandshakeTimers(): void {
    if (this.pingTimer !== undefined) globalThis.clearInterval(this.pingTimer);
    if (this.handshakeTimer !== undefined) globalThis.clearTimeout(this.handshakeTimer);
    this.pingTimer = undefined;
    this.handshakeTimer = undefined;
  }
}
