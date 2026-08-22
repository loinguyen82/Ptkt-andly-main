import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineInput, EngineOutput } from "../types.js";
import { AutoTrendlineWorkerController } from "./controller.js";
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.js";

type FakeListener = (event: unknown) => void;

class FakeWorker {
  readonly messages: WorkerRequest[] = [];
  terminated = false;
  throwOnPost = false;
  autoReady = false;
  private readonly listeners = new Map<string, Set<FakeListener>>();

  postMessage(message: WorkerRequest): void {
    if (this.throwOnPost) throw new Error("post failed");
    this.messages.push(message);
    if (message.type === "PING" && this.autoReady) this.emitMessage({ type: "READY" });
  }

  addEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type) ?? new Set<FakeListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: FakeListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: WorkerResponse): void {
    this.emit("message", { data });
  }

  emitError(message: string): void {
    this.emit("error", { message });
  }

  private emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

const input: EngineInput = {
  symbol: "BTCUSDT",
  timeframe: "1H",
  tickSize: 0.1,
  candles: [],
};

function output(snapshotId: string): EngineOutput {
  return {
    snapshotId,
    symbol: input.symbol,
    timeframe: input.timeframe,
    allLines: [],
    moreLines: [],
    mostRelevantLines: [],
    diagnostics: {
      candleCount: 0,
      segmentCount: 0,
      reactionHighCount: 0,
      reactionLowCount: 0,
      latentPairCount: 0,
      generatedGeometryCount: 0,
      cappedGeometryCount: 0,
      dedupedGeometryCount: 0,
      allCount: 0,
      moreCount: 0,
      mostRelevantCount: 0,
      capApplied: false,
      runtimeMs: 0,
      warnings: [],
    },
  };
}

function controllerFor(worker: FakeWorker, handshakeTimeoutMs = 1_000): AutoTrendlineWorkerController {
  return new AutoTrendlineWorkerController(worker as unknown as Worker, {
    handshakeTimeoutMs,
    pingIntervalMs: 50,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("AutoTrendlineWorkerController", () => {
  it("waits for the READY/PING handshake before posting analysis", async () => {
    const worker = new FakeWorker();
    const controller = controllerFor(worker);
    const result = controller.analyze(input);

    expect(worker.messages).toEqual([{ type: "PING" }]);
    worker.emitMessage({ type: "READY" });
    await Promise.resolve();
    expect(worker.messages[1]).toMatchObject({ type: "ANALYZE", generation: 1 });

    worker.emitMessage({ type: "RESULT", generation: 1, output: output("ready") });
    await expect(result).resolves.toMatchObject({ snapshotId: "ready" });
    controller.dispose();
  });

  it("accepts a synchronous READY response to its initial PING without racing", async () => {
    const worker = new FakeWorker();
    worker.autoReady = true;
    const controller = controllerFor(worker);

    const result = controller.analyze(input);
    await Promise.resolve();
    expect(worker.messages.map((message) => message.type)).toEqual(["PING", "ANALYZE"]);
    worker.emitMessage({ type: "RESULT", generation: 1, output: output("synchronous-ready") });
    await expect(result).resolves.toMatchObject({ snapshotId: "synchronous-ready" });
    controller.dispose();
  });

  it("resolves superseded generations with null and ignores late output", async () => {
    const worker = new FakeWorker();
    worker.autoReady = true;
    const controller = controllerFor(worker);
    const stale = controller.analyze(input);
    await Promise.resolve();

    const fresh = controller.analyze({ ...input, symbol: "ETHUSDT" });
    await expect(stale).resolves.toBeNull();
    await Promise.resolve();
    worker.emitMessage({ type: "RESULT", generation: 1, output: output("stale") });
    worker.emitMessage({
      type: "RESULT",
      generation: 2,
      output: { ...output("fresh"), symbol: "ETHUSDT" },
    });
    await expect(fresh).resolves.toMatchObject({ snapshotId: "fresh", symbol: "ETHUSDT" });
    controller.dispose();
  });

  it("settles pending work on cancel and dispose", async () => {
    const worker = new FakeWorker();
    worker.autoReady = true;
    const controller = controllerFor(worker);
    const cancelled = controller.analyze(input);
    await Promise.resolve();
    controller.cancel();
    await expect(cancelled).resolves.toBeNull();

    const disposed = controller.analyze(input);
    await Promise.resolve();
    controller.dispose();
    await expect(disposed).resolves.toBeNull();
    expect(worker.terminated).toBe(true);
    await expect(controller.analyze(input)).rejects.toThrow("DISPOSED");
  });

  it("settles cancellation before READY and never posts the stale analysis", async () => {
    const worker = new FakeWorker();
    const controller = controllerFor(worker);
    const cancelled = controller.analyze(input);

    controller.cancel();
    await expect(cancelled).resolves.toBeNull();
    worker.emitMessage({ type: "READY" });
    await Promise.resolve();

    expect(worker.messages).toEqual([{ type: "PING" }]);
    controller.dispose();
  });

  it("settles disposal before READY and does not post work after termination", async () => {
    const worker = new FakeWorker();
    const controller = controllerFor(worker);
    const disposed = controller.analyze(input);

    controller.dispose();
    await expect(disposed).resolves.toBeNull();
    worker.emitMessage({ type: "READY" });
    await Promise.resolve();

    expect(worker.messages).toEqual([{ type: "PING" }]);
    expect(worker.terminated).toBe(true);
  });

  it("records a synchronous startup post failure without leaking a pending call", async () => {
    const worker = new FakeWorker();
    worker.throwOnPost = true;
    const controller = controllerFor(worker);

    await expect(controller.analyze(input)).rejects.toThrow("post failed");
    controller.dispose();
    expect(worker.terminated).toBe(true);
  });

  it("rejects pending work when the worker reports a startup failure", async () => {
    const worker = new FakeWorker();
    const controller = controllerFor(worker);
    const result = controller.analyze(input);
    worker.emitError("module failed to load");
    await expect(result).rejects.toThrow("module failed to load");
    controller.dispose();
  });

  it("times out a worker that never completes its handshake", async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const controller = controllerFor(worker, 200);
    const result = controller.analyze(input);
    const rejection = expect(result).rejects.toThrow("READY_TIMEOUT");

    await vi.advanceTimersByTimeAsync(200);
    await rejection;
    controller.dispose();
  });
});
