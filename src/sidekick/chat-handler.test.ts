import { afterEach, describe, expect, it, vi } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { adaptFourTabSnapshot } from "./integration-adapter";
import { selectCandidate } from "./candidate-selector";
import { buildMarketIdentity, buildPricePathProjection } from "./price-path";
import { handleSidekickChat, type SidekickChatResponse } from "./chat-handler";

const cluster = (id: string, price: number): LevelCluster => ({
  id,
  zone: { low: price, high: price },
  members: [{
    id: `${id}:member`,
    engineId: "TEST",
    snapshotId: "engine",
    zone: { low: price, high: price },
    strength: 0.8,
    independenceKey: id,
    label: id,
  }],
  independentSourceCount: 1,
  strengthScore: 0.8,
});

function snapshot(): FourTabAnalysisSnapshot {
  const entry = cluster("entry", 100);
  const target = cluster("target", 110);
  const invalidation = cluster("invalid", 90);
  return {
    snapshotId: "snapshot-chat",
    symbol: "BTCUSDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 10,
    engineSnapshotIds: { TEST: "engine" },
    directionStructure: { label: "Tăng", direction: "BULLISH", reason: "Tăng" },
    priceMap: { checkpoint: entry, targetX: target, invalidation },
    participationLiquidity: { label: "Vừa", reason: "Vừa", partial: false },
    decisionScenario: {
      state: "WATCH",
      direction: "BULLISH",
      confidence: "Khá",
      branches: [{
        type: "PRIMARY",
        direction: "BULLISH",
        reason: "Theo dõi",
        checkpoint: entry,
        targetX: target,
        invalidation,
      }],
      targetX: target,
      invalidation,
    },
  };
}

function requestBody(overrides: Record<string, unknown> = {}) {
  const marketSnapshot = snapshot();
  const candidate = selectCandidate(adaptFourTabSnapshot(marketSnapshot, 100), "CUSTOM_QUESTION", 100);
  if (!candidate) throw new Error("Test fixture must create a Sidekick candidate");
  return {
    snapshotId: marketSnapshot.snapshotId,
    model: "deepseek-v4-flash",
    selectedCandidateId: candidate.id,
    currentPrice: 100,
    pricePrecision: 2,
    locale: "vi-VN",
    messages: [{ role: "user", content: "Entry ở đâu?" }],
    sourceBundle: {
      snapshot: marketSnapshot,
      candidates: [{ id: "client-data-is-not-trusted" }],
      calibrationFingerprint: "client-controlled",
    },
    ...overrides,
  };
}

function workspace() {
  return {
    version: 1,
    contextId: "BTCUSDT:15M:899999",
    market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 101, asOfCloseTime: 899_999, pricePrecision: 2 },
    indicators: {
      rsi14: 56,
      ichimoku: { tenkan: 100, kijun: 99, cloudUpper: 98, cloudLower: 96, pricePosition: "ABOVE_KUMO", tenkanVsKijun: "ABOVE" },
    },
    candles: {
      primary: {
        timeframe: "15M",
        candles: [{ openTime: 0, closeTime: 899_999, open: 99, high: 102, low: 98, close: 101, volume: 1_234, closed: true }],
      },
    },
  };
}

function streamedAnswer(content = "Kết luận: hãy chờ xác nhận.", reasoning = true): Response {
  const events = [
    ...(reasoning ? [{ choices: [{ delta: { reasoning_content: "private reasoning" } }] }] : []),
    { choices: [{ delta: { content } }] },
  ];
  const body = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

describe("Sidekick chat boundary", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rebuilds trusted market context and returns only the final provider answer", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(streamedAnswer());
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickChat({
      method: "POST",
      providerKeyHeader: "sk-session-test",
      clientIdentifier: "chat-success",
      body: JSON.stringify(requestBody()),
    });

    expect(result.status).toBe(200);
    const response = result.body as SidekickChatResponse;
    const marketSnapshot = snapshot();
    const candidate = selectCandidate(adaptFourTabSnapshot(marketSnapshot, 100), "CUSTOM_QUESTION", 100)!;
    const projection = buildPricePathProjection(candidate, 100);
    expect(response).toMatchObject({
      status: "SUCCESS",
      model: "deepseek-v4-flash",
      snapshotId: marketSnapshot.snapshotId,
      marketFingerprint: buildMarketIdentity(marketSnapshot).fingerprint,
      projectionId: projection.projectionId,
      content: "Kết luận: hãy chờ xác nhận.",
      reasoningObserved: true,
    });
    expect(JSON.stringify(response)).not.toContain("private reasoning");
    expect(providerFetch).toHaveBeenCalledTimes(1);
    expect(providerFetch.mock.calls[0][0]).toBe("https://api.vietapi.tech/v1/chat/completions");
    expect(providerFetch.mock.calls[0][1]?.headers).toEqual({
      Authorization: "Bearer sk-session-test",
      "Content-Type": "application/json",
    });
    const upstream = JSON.parse(String(providerFetch.mock.calls[0][1]?.body));
    expect(upstream.stream).toBe(true);
    expect(upstream.messages.map((turn: { role: string }) => turn.role)).toEqual(["system", "user"]);
    expect(upstream.messages[1].content).toBe("Entry ở đâu?");
  });

  it("forces a wick-reaction question onto the deterministic reaction level instead of the route entry", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(streamedAnswer("Mốc phản ứng đã được chọn."));
    vi.stubGlobal("fetch", providerFetch);
    const base = requestBody();
    const sourceBundle = base.sourceBundle as Record<string, unknown>;
    const result = await handleSidekickChat({
      method: "POST",
      providerKeyHeader: "sk-session-reaction",
      clientIdentifier: "chat-reaction-zone",
      body: JSON.stringify({
        ...base,
        messages: [{ role: "user", content: "Chọn cho tôi vùng chạm sẽ rút râu cao" }],
        sourceBundle: {
          ...sourceBundle,
          reactionLevels: [
            {
              id: "long-4h",
              timeframe: "4H",
              side: "LONG",
              price: 99,
              strengthScore: 70,
              touches: 4,
              confirmedReactions: 2,
              distancePercent: 999,
              sourceKind: "TRENDLINE",
              sourceObjectId: "trendline:4h:long",
              asOfCloseTime: 10,
              isProbability: false,
            },
            {
              id: "long-1h-stronger",
              timeframe: "1H",
              side: "LONG",
              price: 98,
              strengthScore: 88,
              touches: 6,
              confirmedReactions: 4,
              distancePercent: 999,
              sourceKind: "STRUCTURE",
              asOfCloseTime: 10,
              isProbability: false,
            },
            {
              id: "short-4h",
              timeframe: "4H",
              side: "SHORT",
              price: 102,
              strengthScore: 96,
              touches: 7,
              confirmedReactions: 5,
              distancePercent: 999,
              sourceKind: "TRENDLINE",
              asOfCloseTime: 10,
              isProbability: false,
            },
          ],
        },
      }),
    });

    expect(result.status).toBe(200);
    const upstream = JSON.parse(String(providerFetch.mock.calls[0][1]?.body));
    const systemPrompt = upstream.messages[0].content as string;
    expect(systemPrompt).toContain("Mốc phản ứng bắt buộc dùng: LONG, chờ rút râu dưới hoặc bật lên trên 1H; mốc 98");
    expect(systemPrompt).toContain("sức mạnh engine 88/100 (điểm chất lượng, không phải xác suất)");
    expect(systemPrompt).toContain("SHORT, chờ rút râu trên hoặc bị từ chối xuống trên 4H; mốc 102");
    expect(systemPrompt).toContain("Không được thay mốc phản ứng đã chọn bằng vùng entry");
    expect(systemPrompt).not.toContain("Mốc phản ứng bắt buộc dùng: LONG, chờ rút râu dưới hoặc bật lên trên 4H; mốc 99");
  });

  it("bounds a long provider answer so the next conversation turn remains valid", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(streamedAnswer("x".repeat(4_500), false));
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickChat({
      method: "POST",
      providerKeyHeader: "sk-session-long-answer",
      clientIdentifier: "chat-long-answer",
      body: JSON.stringify(requestBody()),
    });

    expect(result.status).toBe(200);
    const content = (result.body as SidekickChatResponse).content;
    expect(content).toHaveLength(4_000);
    expect(content.endsWith("…")).toBe(true);
  });

  it("maps an NVIDIA model-route error to a safe failure instead of assistant content", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(streamedAnswer("[NVIDIA NIM Error 404]:", false)));

    const result = await handleSidekickChat({
      method: "POST",
      providerKeyHeader: "sk-session-model-route",
      clientIdentifier: "chat-model-route-error",
      body: JSON.stringify(requestBody({ model: "deepseek-v4-pro" })),
    });

    expect(result).toEqual({ status: 502, body: { error: "SIDEKICK_MODEL_UNAVAILABLE" } });
    expect(JSON.stringify(result)).not.toContain("NVIDIA NIM");
  });

  it("answers from trusted market facts when no trade setup exists", async () => {
    const marketSnapshot = snapshot();
    const noSetupSnapshot: FourTabAnalysisSnapshot = {
      ...marketSnapshot,
      decisionScenario: {
        ...marketSnapshot.decisionScenario,
        state: "NO_TRADE",
        direction: "NEUTRAL",
        branches: [],
        targetX: undefined,
        invalidation: undefined,
      },
      priceMap: {},
    };
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(streamedAnswer("**Tóm tắt**\nChưa có setup; hãy chờ cấu trúc rõ hơn.", false));

    const result = await handleSidekickChat({
      method: "POST",
      environmentKey: "sk-server-market-only",
      providerFetch,
      clientIdentifier: "chat-market-only",
      body: JSON.stringify(requestBody({
        selectedCandidateId: undefined,
        messages: [{ role: "user", content: "Tình hình hiện tại thế nào?" }],
        sourceBundle: {
          snapshot: noSetupSnapshot,
          candidates: [{ id: "client-candidate-must-be-ignored" }],
          calibrationFingerprint: "client-controlled",
        },
      })),
    });

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      status: "SUCCESS",
      snapshotId: noSetupSnapshot.snapshotId,
      projectionId: null,
      content: "Tóm tắt\nChưa có setup; hãy chờ cấu trúc rõ hơn.",
    });
    const upstream = JSON.parse(String(providerFetch.mock.calls[0][1]?.body));
    expect(upstream.messages[0].content).toContain("Snapshot hiện không tạo được setup giao dịch hợp lệ");
    expect(upstream.messages[0].content).toContain("không được suy diễn các mốc trên thành lệnh giao dịch");
    expect(JSON.stringify(result.body)).not.toContain("**");
  });

  it("answers from the dashboard workspace without requiring an engine setup", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(streamedAnswer("Ichimoku M15 đang nghiêng tăng.", false));

    const result = await handleSidekickChat({
      method: "POST",
      providerKeyHeader: "sk-workspace-test",
      providerFetch,
      clientIdentifier: "chat-workspace",
      body: JSON.stringify({
        snapshotId: "BTCUSDT:15M:899999",
        model: "deepseek-v4-flash",
        currentPrice: 101,
        pricePrecision: 2,
        locale: "vi-VN",
        messages: [{ role: "user", content: "BTC M15 theo Ichimoku thế nào?" }],
        workspace: workspace(),
      }),
    });

    expect(result).toMatchObject({
      status: 200,
      body: { status: "SUCCESS", model: "deepseek-v4-flash", projectionId: null, content: "Ichimoku M15 đang nghiêng tăng." },
    });
    const upstream = JSON.parse(String(providerFetch.mock.calls[0][1]?.body));
    expect(upstream.messages[0].content).toContain("Engine chỉ là một nguồn tham khảo");
    expect(upstream.messages[0].content).toContain('"timeframe":"15M"');
    expect(upstream.messages[0].content).toContain('"tenkan":100');
  });

  it("falls back to the default model when a selected route reports auth failure", async () => {
    const providerFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("route auth failure", { status: 401 }))
      .mockResolvedValueOnce(streamedAnswer("Đã trả lời bằng model dự phòng.", false));

    const result = await handleSidekickChat({
      method: "POST",
      providerKeyHeader: "sk-limited-model-test",
      providerFetch,
      clientIdentifier: "chat-model-auth-fallback",
      body: JSON.stringify({
        snapshotId: "BTCUSDT:15M:899999",
        model: "gpt-5.6-terra",
        currentPrice: 101,
        locale: "vi-VN",
        messages: [{ role: "user", content: "BTC M15 thế nào?" }],
        workspace: workspace(),
      }),
    });

    expect(result).toMatchObject({ status: 200, body: { model: "deepseek-v4-flash", content: "Đã trả lời bằng model dự phòng." } });
    expect(JSON.parse(String(providerFetch.mock.calls[1][1]?.body)).model).toBe("deepseek-v4-flash");
  });

  it("rejects a client-invented candidate before contacting the provider", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickChat({
      method: "POST",
      environmentKey: "sk-server-test",
      clientIdentifier: "chat-invented-candidate",
      body: JSON.stringify(requestBody({ selectedCandidateId: "invented-candidate" })),
    });

    expect(result).toEqual({ status: 422, body: { error: "NO_VALID_SETUP" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it.each([
    [[{ role: "assistant", content: "Không được mở đầu bằng assistant" }]],
    [[{ role: "user", content: "Một" }, { role: "user", content: "Hai" }]],
    [[{ role: "user", content: "x".repeat(501) }]],
    [[{ role: "user", content: `${" ".repeat(500)}x` }]],
  ])("rejects malformed or oversized conversation turns: %j", async (messages) => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickChat({
      method: "POST",
      environmentKey: "sk-server-test",
      clientIdentifier: `chat-invalid-${messages[0].content.length}-${messages.length}`,
      body: JSON.stringify(requestBody({ messages })),
    });

    expect(result).toEqual({ status: 400, body: { error: "INVALID_REQUEST" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("propagates request cancellation to the upstream stream", async () => {
    const providerFetch = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", providerFetch);
    const controller = new AbortController();
    const pending = handleSidekickChat({
      method: "POST",
      environmentKey: "sk-server-test",
      clientIdentifier: "chat-abort",
      signal: controller.signal,
      body: JSON.stringify(requestBody()),
    });

    await vi.waitFor(() => expect(providerFetch).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(pending).resolves.toEqual({ status: 499, body: { error: "REQUEST_ABORTED" } });
  });
});
