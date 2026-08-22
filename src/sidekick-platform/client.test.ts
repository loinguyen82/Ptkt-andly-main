import { afterEach, describe, expect, it, vi } from "vitest";
import { createSidekickAiRun, decideSidekickAiAction, streamSidekickAiRun } from "./client";

const request = {
  version: "1.0.0" as const,
  message: "Phân tích BTC khung M15",
  context: {
    workspaceId: "spidertrend-default",
    conversationScope: "CHART" as const,
    chartContext: {
      symbol: "BTCUSDT",
      timeframe: "15M",
      exchange: "BINANCE" as const,
      indicators: [],
      drawings: [],
    },
  },
};

describe("Sidekick AI browser client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("creates a run without sending a provider key", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
      expect((init?.headers as Record<string, string>)["X-Sidekick-Provider-Key"]).toBeUndefined();
      return new Response(JSON.stringify({ version: "1.0.0", runId: "run_1", conversationId: "conv_1", status: "QUEUED", streamUrl: "/api/ai/runs/run_1/stream" }), { status: 202 });
    });
    vi.stubGlobal("fetch", fetcher);
    await expect(createSidekickAiRun(request)).resolves.toMatchObject({ runId: "run_1", status: "QUEUED" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("parses streamed text and structured completion events", async () => {
    const response = {
      schemaVersion: "1.0",
      summary: "BTC đang giữ cấu trúc tăng.",
      sections: [{ title: "Trend", content: "Bullish" }],
      evidence: [],
      actions: [],
      warnings: [],
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`event: ai.text.delta\ndata: {"runId":"run_1","delta":"BTC đang giữ "}\n\n`));
        controller.enqueue(new TextEncoder().encode(`event: ai.run.completed\ndata: {"runId":"run_1","response":${JSON.stringify(response)}}\n\n`));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } })));
    const deltas: string[] = [];
    await expect(streamSidekickAiRun("/api/ai/runs/run_1/stream", { onDelta: (delta) => deltas.push(delta) })).resolves.toEqual(response);
    expect(deltas).toEqual(["BTC đang giữ "]);
  });
  it("posts an explicit confirm/reject decision to the run action endpoint", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("/api/ai/runs/run_1/actions/action_1/confirm");
      expect(init?.method).toBe("POST");
      return new Response(JSON.stringify({
        runId: "run_1",
        action: { id: "action_1", type: "SAVE_SCANNER", permission: "SAFE_WRITE", payload: {}, evidenceIds: [], expiresAt: Date.now() + 60_000, requiresConfirmation: true },
        status: "CONFIRMED",
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetcher);
    await expect(decideSidekickAiAction("run_1", "action_1", "CONFIRM")).resolves.toMatchObject({ runId: "run_1", status: "CONFIRMED" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
