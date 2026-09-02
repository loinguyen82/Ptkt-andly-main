// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { EngineOutput } from "@/spidertrend-auto-trendline";
import type {
  WorkerRequest,
  WorkerResponse,
} from "@/spidertrend-auto-trendline/runtime/worker-protocol";
import type { TrendlineAnalysisRequest } from "./trendlineAnalysis";
import { useTrendlineAnalysis } from "./useTrendlineAnalysis";

type FakeListener = (event: unknown) => void;

class FakeBrowserWorker {
  static readonly instances: FakeBrowserWorker[] = [];

  readonly messages: WorkerRequest[] = [];
  readonly url: URL;
  readonly options: WorkerOptions | undefined;
  terminated = false;
  private readonly listeners = new Map<string, Set<FakeListener>>();

  constructor(url: URL, options?: WorkerOptions) {
    this.url = url;
    this.options = options;
    FakeBrowserWorker.instances.push(this);
  }

  postMessage(message: WorkerRequest): void {
    this.messages.push(message);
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
    for (const listener of this.listeners.get("message") ?? []) listener({ data });
  }
}

const closedCandle: BinanceFuturesKline = {
  openTime: 1,
  closeTime: 2,
  open: 100,
  high: 102,
  low: 99,
  close: 101,
  volume: 10,
  isClosed: true,
};

function request(
  symbol = "BTCUSDT",
  timeframe = "1H",
  analysisType?: TrendlineAnalysisRequest["analysisType"],
): TrendlineAnalysisRequest {
  return {
    symbol,
    timeframe,
    tickSize: 0.1,
    klines: [closedCandle],
    ...(analysisType ? { analysisType } : {}),
  };
}

function output(
  snapshotId: string,
  symbol = "BTCUSDT",
  timeframe = "1H",
): EngineOutput {
  return {
    snapshotId,
    symbol,
    timeframe,
    allLines: [],
    moreLines: [],
    mostRelevantLines: [],
    diagnostics: {
      candleCount: 1,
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

afterEach(() => {
  FakeBrowserWorker.instances.length = 0;
  vi.unstubAllGlobals();
});

describe("useTrendlineAnalysis worker lifecycle", () => {
  it("constructs a module worker and terminates it on unmount", async () => {
    vi.stubGlobal("Worker", FakeBrowserWorker);
    const { unmount } = renderHook(() => useTrendlineAnalysis(request()));

    await waitFor(() => expect(FakeBrowserWorker.instances).toHaveLength(1));
    const worker = FakeBrowserWorker.instances[0];
    expect(worker.url.pathname.replace(/\\/g, "/"))
      .toMatch(/\/src\/spidertrend-auto-trendline\/runtime\/worker\.ts$/);
    expect(worker.options).toMatchObject({ type: "module", name: "auto-trendline" });

    unmount();
    expect(worker.terminated).toBe(true);
  });

  it("never publishes a late generation after the market changes", async () => {
    vi.stubGlobal("Worker", FakeBrowserWorker);
    const { result, rerender, unmount } = renderHook(
      ({ analysisRequest }) => useTrendlineAnalysis(analysisRequest),
      { initialProps: { analysisRequest: request() } },
    );
    await waitFor(() => expect(FakeBrowserWorker.instances).toHaveLength(1));
    const worker = FakeBrowserWorker.instances[0];

    await act(async () => {
      worker.emitMessage({ type: "READY" });
      await Promise.resolve();
    });
    const firstGeneration = worker.messages.find(
      (message): message is Extract<WorkerRequest, { type: "ANALYZE" }> => message.type === "ANALYZE",
    )?.generation;
    expect(firstGeneration).toBeTypeOf("number");

    rerender({ analysisRequest: request("ETHUSDT", "4H") });
    await waitFor(() => expect(
      worker.messages.filter((message) => message.type === "ANALYZE"),
    ).toHaveLength(2));
    const generations = worker.messages
      .filter((message): message is Extract<WorkerRequest, { type: "ANALYZE" }> => message.type === "ANALYZE")
      .map((message) => message.generation);

    await act(async () => {
      worker.emitMessage({
        type: "RESULT",
        generation: firstGeneration!,
        output: output("late-btc"),
      });
      await Promise.resolve();
    });
    expect(result.current.output).toMatchObject({ symbol: "ETHUSDT", timeframe: "4H" });
    expect(result.current.output.snapshotId).not.toBe("late-btc");

    await act(async () => {
      worker.emitMessage({
        type: "RESULT",
        generation: generations[1],
        output: output("fresh-eth", "ETHUSDT", "4H"),
      });
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.output.snapshotId).toBe("fresh-eth"));
    unmount();
  });

  it("starts a new worker generation when Analysis Type changes", async () => {
    vi.stubGlobal("Worker", FakeBrowserWorker);
    const { rerender, unmount } = renderHook(
      ({ analysisRequest }) => useTrendlineAnalysis(analysisRequest),
      { initialProps: { analysisRequest: request("BTCUSDT", "1H", "enhanced") } },
    );
    await waitFor(() => expect(FakeBrowserWorker.instances).toHaveLength(1));
    const worker = FakeBrowserWorker.instances[0];

    await act(async () => {
      worker.emitMessage({ type: "READY" });
      await Promise.resolve();
    });
    await waitFor(() => expect(
      worker.messages.filter((message) => message.type === "ANALYZE"),
    ).toHaveLength(1));
    const first = worker.messages.find(
      (message): message is Extract<WorkerRequest, { type: "ANALYZE" }> => message.type === "ANALYZE",
    )!;
    expect(first.input.settings).toMatchObject({ reactionLeftBars: 5, reactionRightBars: 5 });

    rerender({ analysisRequest: request("BTCUSDT", "1H", "original") });
    await waitFor(() => expect(
      worker.messages.filter((message) => message.type === "ANALYZE"),
    ).toHaveLength(2));
    const second = worker.messages
      .filter((message): message is Extract<WorkerRequest, { type: "ANALYZE" }> => message.type === "ANALYZE")
      .at(-1)!;
    expect(second.input.settings).toMatchObject({ reactionLeftBars: 13, reactionRightBars: 13 });
    expect(second.generation).not.toBe(first.generation);
    unmount();
  });

  it("falls back synchronously when Worker is unavailable", () => {
    vi.stubGlobal("Worker", undefined);
    const { result, unmount } = renderHook(() => useTrendlineAnalysis(request()));

    expect(result.current.output).toMatchObject({ symbol: "BTCUSDT", timeframe: "1H" });
    expect(result.current.output.diagnostics.warnings)
      .not.toContain("AUTO_TRENDLINE_WORKER_PENDING");
    unmount();
  });

  it("falls back when browser worker construction throws", async () => {
    class ThrowingWorker {
      constructor() {
        throw new Error("worker blocked");
      }
    }
    vi.stubGlobal("Worker", ThrowingWorker);
    const { result, unmount } = renderHook(() => useTrendlineAnalysis(request()));

    await waitFor(() => expect(result.current.output.diagnostics.warnings)
      .not.toContain("AUTO_TRENDLINE_WORKER_PENDING"));
    expect(result.current.output).toMatchObject({ symbol: "BTCUSDT", timeframe: "1H" });
    unmount();
  });
});
