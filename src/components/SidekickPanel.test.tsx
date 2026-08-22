// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SidekickPanel from "./SidekickPanel";
import { adaptFourTabSnapshot } from "@/sidekick/integration-adapter";
import { selectCandidate } from "@/sidekick/candidate-selector";
import { buildMarketIdentity, buildPricePathProjection } from "@/sidekick/price-path";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import type { SidekickAnalyzeResponse, SidekickReactionLevel } from "@/sidekick/types";
import type { SidekickWorkspaceContext } from "@/sidekick/workspace-context";

const cluster = (id: string, price: number): LevelCluster => ({
  id,
  zone: { low: price, high: price },
  members: [{
    id: `${id}:member`,
    engineId: "TEST",
    snapshotId: "engine-snapshot",
    zone: { low: price, high: price },
    strength: 1,
    independenceKey: id,
    label: id,
  }],
  independentSourceCount: 1,
  strengthScore: 1,
});

const snapshot = (snapshotId: string): FourTabAnalysisSnapshot => {
  const entry = cluster(`${snapshotId}:entry`, 100);
  const target = cluster(`${snapshotId}:target`, 110);
  const invalidation = cluster(`${snapshotId}:invalid`, 95);
  return {
    snapshotId,
    symbol: snapshotId,
    primaryTimeframe: "4H",
    asOfCloseTime: 10,
    engineSnapshotIds: { TEST: "engine-snapshot" },
    directionStructure: { label: "Up", direction: "BULLISH", reason: "Up" },
    priceMap: { checkpoint: entry, targetX: target, invalidation },
    participationLiquidity: { label: "Normal", reason: "Normal", partial: false },
    decisionScenario: {
      state: "WATCH",
      direction: "BULLISH",
      confidence: "Cao",
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "Watch", checkpoint: entry, targetX: target, invalidation }],
    },
  };
};

function response(marketSnapshot: FourTabAnalysisSnapshot, currentPrice: number): SidekickAnalyzeResponse {
  const candidates = adaptFourTabSnapshot(marketSnapshot, currentPrice);
  const selected = selectCandidate(candidates, "PROJECT_PATH", currentPrice);
  if (!selected) throw new Error("Test fixture must create a Sidekick candidate");
  const pricePath = buildPricePathProjection(selected, currentPrice);
  return {
    requestId: "old-request",
    snapshotId: marketSnapshot.snapshotId,
    marketFingerprint: buildMarketIdentity(marketSnapshot).fingerprint,
    projectionId: pricePath.projectionId,
    model: "kimi-k2.6",
    status: "SUCCESS",
    facts: {
      statusLabel: "ĐIỂM_CHỜ",
      entryLabel: "entry",
      sourceLabel: "source",
      expectedDestinationLabel: "target",
      targetLabels: ["target"],
      invalidationLabel: "invalid",
      qualityLabel: "quality",
      stale: false,
    },
    renderedNarrative: {
      headline: "OLD SNAPSHOT RESPONSE",
      opening: "old",
      scenario: "old",
      reasons: [],
      contradictions: ["Còn một điểm mâu thuẫn cần theo dõi."],
      expectedPath: "old",
      pathSteps: ["Chờ giá xác nhận vùng đang theo dõi."],
      entry: "old",
      confirmation: "Chờ nến đóng xác nhận.",
      targets: [],
      invalidation: "Bỏ kịch bản nếu vùng bảo vệ bị xuyên.",
      quality: "Mức độ rõ ràng: khá rõ.",
      finalConclusion: "old",
    },
    pricePath,
    chartOperations: [{ type: "FOCUS_ZONE", zoneId: "old", role: "TARGET", zone: { low: 1, high: 1, mid: 1 }, label: "OLD_SERVER" }],
    warnings: [],
  };
}

function jsonApiResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "Content-Type": "application/json" }),
    text: async () => JSON.stringify(body),
  };
}

const reactionLevel = (
  id: string,
  timeframe: string,
  price: number,
  strengthScore: number,
  overrides: Partial<SidekickReactionLevel> = {},
): SidekickReactionLevel => ({
  id,
  timeframe,
  side: "LONG",
  price,
  strengthScore,
  touches: 4,
  confirmedReactions: 3,
  distancePercent: 999,
  sourceKind: "TRENDLINE",
  sourceObjectId: `trendline:${id}`,
  asOfCloseTime: 1_000,
  isProbability: false,
  ...overrides,
});

function workspace(currentPrice: number): SidekickWorkspaceContext {
  return {
    version: 1,
    contextId: "BTCUSDT:4H:live",
    market: { symbol: "BTCUSDT", timeframe: "4H", currentPrice, updatedAt: Date.now() },
    candles: {
      primary: {
        timeframe: "4H",
        candles: [{ openTime: 0, closeTime: 14_399_999, open: 99, high: 101, low: 98, close: 100, volume: 10, closed: true }],
      },
    },
  };
}

describe("Sidekick price path and API key experience", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders a deterministic accessible route and chart path without an API key", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const onChartOperations = vi.fn();

    render(<SidekickPanel snapshot={snapshot("snapshot-local")} currentPrice={100} onChartOperations={onChartOperations} />);

    const selector = screen.getByRole("group", { name: "Chọn kịch bản" });
    expect(within(selector).getByRole("button", { name: "Đường giá", pressed: true })).toBeTruthy();
    const route = screen.getByRole("region", { name: "Đường giá có thể đi" });
    expect(route.classList.contains("engine-update-frame")).toBe(true);
    const timeline = within(route).getByRole("list", { name: "Đường giá có thể đi" });
    expect(timeline.querySelectorAll(".sidekick-path-step").length).toBeGreaterThan(1);
    expect(timeline.querySelector(".sidekick-current-node")).toBeTruthy();
    expect(within(timeline).getByText("Giá hiện tại")).toBeTruthy();
    expect(within(timeline).getByText("Chờ nến đóng vượt vùng")).toBeTruthy();
    expect(within(timeline).getByText("Chờ quay lại kiểm tra")).toBeTruthy();
    expect(within(timeline).getByText("Bây giờ")).toBeTruthy();
    expect(within(timeline).getByText("Kế tiếp")).toBeTruthy();
    expect(within(timeline).queryByText("Mục tiêu gần")).toBeNull();
    expect(timeline.querySelector('[aria-current="step"]')).toBeTruthy();
    expect(within(route).getByText("Bước hiện tại")).toBeTruthy();
    expect(within(route).getByText("1/4")).toBeTruthy();
    const expandRoute = within(route).getByRole("button", { name: "Xem đủ 4 bước" });
    expect(expandRoute.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expandRoute);
    expect(within(route).getByRole("button", { name: "Thu gọn" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(route).getByText("Chờ phản ứng rồi mới vào")).toBeTruthy();
    expect(within(route).getByText("Mục tiêu gần")).toBeTruthy();
    const brief = screen.getByRole("status", { name: "Việc cần làm ngay" });
    expect(within(brief).getByText("Nên chờ")).toBeTruthy();
    expect(within(brief).getByText("Chờ nến đóng vượt vùng")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Tiến độ lộ trình" }).getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText("Đang ở vùng")).toBeTruthy();
    expect(within(route).getByRole("note", { name: "Khi nào bỏ kịch bản" })).toBeTruthy();
    expect(within(route).getByText("Đây là kịch bản có điều kiện; không cam kết hướng đi và không dự đoán thời điểm chạm.")).toBeTruthy();
    expect(route.textContent).not.toMatch(/Mục tiêu [XYZ]/);

    fireEvent.click(within(selector).getByRole("button", { name: "Canh mua" }));
    expect(within(selector).getByRole("button", { name: "Canh mua", pressed: true })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Kết nối Sidekick" })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    const emitted = onChartOperations.mock.calls.flatMap(([operations]) => operations);
    expect(emitted.some((operation) => operation.type === "PROJECTED_PATH")).toBe(true);
  });

  it("fills a suggested question and lets the user cancel an in-flight explanation", async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise(() => undefined);
    }));
    render(<SidekickPanel snapshot={snapshot("snapshot-cancel")} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Tôi cần chờ điều gì tiếp theo?" }));
    const input = screen.getByLabelText("Bạn muốn hỏi thêm điều gì?") as HTMLInputElement;
    expect(input.value).toBe("Tôi cần chờ điều gì tiếp theo?");

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Dừng phân tích" })).toBeTruthy());
    expect(screen.getByRole("status", { name: "Trạng thái AI" }).textContent).toContain("Đã nhận câu hỏi");
    fireEvent.change(input, { target: { value: "Câu hỏi tiếp theo" } });
    fireEvent.submit(input.closest("form")!);
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    expect(requestSignal?.aborted).toBe(false);
    const cancelButton = screen.getByRole("button", { name: "Dừng phân tích" });
    cancelButton.focus();
    fireEvent.click(cancelButton);

    expect(requestSignal?.aborted).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Nhờ AI giải thích" }));
    expect(within(screen.getByRole("region", { name: "Cuộc trò chuyện Sidekick" })).getByRole("status").textContent).toContain("Đã dừng theo yêu cầu");
  });

  it("settles an in-flight request when the presentation mode changes", async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise(() => undefined);
    }));
    const marketSnapshot = snapshot("snapshot-presentation-change");
    const view = render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Dừng phân tích" })).toBeTruthy());

    view.rerender(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} presentationMode="TEXT_ONLY" />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Nhờ AI giải thích" })).toBeTruthy());
    expect(requestSignal?.aborted).toBe(true);
    expect(screen.getByRole("region", { name: "Cuộc trò chuyện Sidekick" }).textContent).toContain("chế độ hiển thị vừa thay đổi");
    expect(screen.queryByRole("status", { name: "Trạng thái AI" })).toBeNull();
  });

  it("sends the selected model and entry question with the grounded snapshot", async () => {
    const fetchSpy = vi.fn(() => new Promise(() => undefined));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={snapshot("snapshot-model")} currentPrice={100} model="claude-sonnet-5" />);

    expect(screen.getByText("Claude Sonnet 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Entry tối ưu đang ở vùng nào?" }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const requestCall = fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    expect(requestCall[0]).toBe("/api/sidekick/chat");
    const payload = JSON.parse(String(requestCall[1].body));
    expect(payload.model).toBe("claude-sonnet-5");
    expect(payload.messages).toEqual([{ role: "user", content: "Entry tối ưu đang ở vùng nào?" }]);
    expect(payload.sourceBundle.snapshot.snapshotId).toBe("snapshot-model");
    const conversation = screen.getByRole("region", { name: "Cuộc trò chuyện Sidekick" });
    expect(conversation.textContent).toContain("Entry tối ưu đang ở vùng nào?");
    expect(conversation.textContent).toContain("Engine đang theo dõi vùng");
  });

  it("answers a wick-reaction question from the strongest engine level without substituting route entry", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <SidekickPanel
        snapshot={snapshot("snapshot-reaction-local")}
        currentPrice={100}
        reactionLevels={[
          reactionLevel("reaction-4h", "4H", 92, 74),
          reactionLevel("reaction-1h", "1H", 88, 91, { touches: 5, confirmedReactions: 4 }),
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Vùng chạm nào có phản ứng rút râu mạnh nhất?" }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    const conversation = await screen.findByRole("region", { name: "Cuộc trò chuyện Sidekick" });
    expect(conversation.textContent).toContain("mốc 88");
    expect(conversation.textContent).toContain("LONG, chờ rút râu dưới");
    expect(conversation.textContent).toContain("trên 1H");
    expect(conversation.textContent).toContain("91/100");
    expect(conversation.textContent).not.toContain("theo dõi vùng 100");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps a keyed wick-entry question on the authoritative engine path", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <SidekickPanel
        snapshot={snapshot("snapshot-reaction-keyed")}
        currentPrice={100}
        providerKey="sk-test-session-key"
        reactionLevels={[reactionLevel("reaction-keyed", "4H", 90, 86, { distancePercent: 777 })]}
      />,
    );

    const input = screen.getByLabelText("Bạn muốn hỏi thêm điều gì?");
    fireEvent.change(input, { target: { value: "entry cho rút râu ở đâu" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    expect((await screen.findByText(/Mốc phản ứng engine chọn lúc này/)).textContent).toContain("mốc 90");
    expect(screen.getByText("Engine · phản hồi tức thì")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lets AI explain the market safely when the engine has no valid setup", async () => {
    const marketSnapshot = snapshot("snapshot-no-setup");
    const noSetupSnapshot = {
      ...marketSnapshot,
      decisionScenario: { ...marketSnapshot.decisionScenario, state: "NO_TRADE" as const, branches: [] },
    };
    const fetchSpy = vi.fn(async () => jsonApiResponse({
      status: "SUCCESS",
      model: "deepseek-v4-flash",
      snapshotId: noSetupSnapshot.snapshotId,
      marketFingerprint: buildMarketIdentity(noSetupSnapshot).fingerprint,
      projectionId: null,
      content: "Hiện chưa có setup hợp lệ; xu hướng vẫn có thể được giải thích từ snapshot.",
      reasoningObserved: false,
    }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={noSetupSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));
    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Entry tối ưu ở đâu?" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(screen.getByText(/Hiện chưa có setup hợp lệ/)).toBeTruthy());
    expect(screen.getByRole("region", { name: "Cuộc trò chuyện Sidekick" }).textContent).toContain("Entry tối ưu ở đâu?");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const requestCall = fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    const payload = JSON.parse(String(requestCall[1].body));
    expect(payload.selectedCandidateId).toBeUndefined();
  });

  it("answers identity questions without requiring a trading setup or provider call", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const marketSnapshot = snapshot("snapshot-identity");
    const noSetupSnapshot = {
      ...marketSnapshot,
      decisionScenario: { ...marketSnapshot.decisionScenario, state: "NO_TRADE" as const, branches: [] },
    };
    render(<SidekickPanel snapshot={noSetupSnapshot} currentPrice={100} />);

    fireEvent.change(screen.getByLabelText("B\u1ea1n mu\u1ed1n h\u1ecfi th\u00eam \u0111i\u1ec1u g\u00ec?"), { target: { value: "B\u1ea1n l\u00e0 ai?" } });
    fireEvent.click(screen.getByRole("button", { name: "G\u1eedi c\u00e2u h\u1ecfi cho Sidekick" }));

    await waitFor(() => expect(screen.getByText(/M\u00ecnh l\u00e0 Sidekick c\u1ee7a SpiderTrade/u)).toBeTruthy());
    expect(screen.queryByText(/engine ch\u01b0a c\u00f3 v\u00f9ng entry/u)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("advances retest progress only from the closed-candle engine and keeps it monotonic", () => {
    vi.stubGlobal("fetch", vi.fn());
    const marketSnapshot = snapshot("snapshot-monotonic");
    const confirmedSnapshot = {
      ...marketSnapshot,
      decisionScenario: { ...marketSnapshot.decisionScenario, state: "CONFIRMED" as const },
    };
    const view = render(<SidekickPanel snapshot={confirmedSnapshot} currentPrice={105} />);

    expect(screen.getByRole("progressbar", { name: "Tiến độ lộ trình" }).getAttribute("aria-valuenow")).toBe("25");
    view.rerender(<SidekickPanel snapshot={confirmedSnapshot} currentPrice={100} />);
    expect(screen.getByRole("progressbar", { name: "Tiến độ lộ trình" }).getAttribute("aria-valuenow")).toBe("25");

    const retestConfirmedSnapshot = {
      ...marketSnapshot,
      decisionScenario: { ...marketSnapshot.decisionScenario, state: "RETESTING" as const },
    };
    view.rerender(<SidekickPanel snapshot={retestConfirmedSnapshot} currentPrice={100} />);
    expect(screen.getByRole("progressbar", { name: "Tiến độ lộ trình" }).getAttribute("aria-valuenow")).toBe("50");

    const delayedLifecycleSnapshot = {
      ...marketSnapshot,
      decisionScenario: { ...marketSnapshot.decisionScenario, state: "WATCH" as const },
    };
    view.rerender(<SidekickPanel snapshot={delayedLifecycleSnapshot} currentPrice={105} />);
    expect(screen.getByRole("progressbar", { name: "Tiến độ lộ trình" }).getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByRole("status", { name: "Việc cần làm ngay" }).textContent).toContain("Chờ phản ứng rồi mới vào");
  });

  it("shows the full structured AI explanation instead of hiding path and risk details", async () => {
    const marketSnapshot = snapshot("snapshot-full-answer");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(response(marketSnapshot, 100)),
    })));
    render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));

    await waitFor(() => expect(screen.getByText("OLD SNAPSHOT RESPONSE")).toBeTruthy());
    const detailsToggle = screen.getByText("Xem phân tích chi tiết");
    expect((detailsToggle.closest("details") as HTMLDetailsElement).open).toBe(false);
    fireEvent.click(detailsToggle);
    expect((detailsToggle.closest("details") as HTMLDetailsElement).open).toBe(true);
    expect(screen.getByRole("list", { name: "Các bước Sidekick giải thích" })).toBeTruthy();
    expect(screen.getByText("Điểm còn mâu thuẫn")).toBeTruthy();
    expect(screen.getByText("Điều kiện xác nhận")).toBeTruthy();
    expect(screen.getByText("Điều kiện dừng")).toBeTruthy();
  });

  it("tries the server-configured provider before asking for a session key", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: false,
      status: 503,
      text: async () => JSON.stringify({ error: "SIDEKICK_PROVIDER_NOT_CONFIGURED" }),
    }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={snapshot("snapshot-popup")} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Canh mua" }));
    expect(screen.queryByRole("dialog", { name: "Kết nối Sidekick" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" })).toBeTruthy());
    expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" }).classList.contains("ui-dialog-surface")).toBe(true);
    expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" }).parentElement?.classList.contains("ui-dialog-backdrop")).toBe(true);
    expect(screen.getByText("Chỉ nhập VietAPI key khi máy chủ chưa được cấu hình sẵn.")).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect((fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit])[1].headers).toEqual({ "Content-Type": "application/json" });

    fireEvent.click(screen.getByRole("button", { name: "Đóng cửa sổ API key" }));
    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Tôi cần chờ gì?" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" })).toBeTruthy());
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("shows an actionable error when a successful server response is incomplete", async () => {
    const marketSnapshot = snapshot("snapshot-incomplete-response");
    const incomplete = { ...response(marketSnapshot, 100), renderedNarrative: undefined };
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(incomplete),
    })));
    render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("dữ liệu chưa đầy đủ"));
    expect(screen.queryByText("OLD SNAPSHOT RESPONSE")).toBeNull();
    expect(screen.getByRole("button", { name: "Nhờ AI giải thích" })).toBeTruthy();
  });

  it("explains a server response that does not match the active snapshot", async () => {
    const marketSnapshot = snapshot("snapshot-response-mismatch");
    const mismatched = { ...response(marketSnapshot, 100), snapshotId: "different-snapshot" };
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mismatched),
    })));
    render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));

    const conversation = await screen.findByRole("region", { name: "Cuộc trò chuyện Sidekick" });
    await waitFor(() => expect(within(conversation).getByRole("status").textContent).toContain("không còn khớp với snapshot hiện tại"));
    expect(screen.queryByText("OLD SNAPSHOT RESPONSE")).toBeNull();
    expect(screen.getByRole("button", { name: "Nhờ AI giải thích" })).toBeTruthy();
  });

  it("keeps the engine fallback usable without forcing a session-key dialog", async () => {
    const marketSnapshot = snapshot("snapshot-server-fallback");
    const fallbackResponse = {
      ...response(marketSnapshot, 100),
      status: "FALLBACK" as const,
      warnings: ["VietAPI network request failed"],
    };
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(fallbackResponse),
    })));
    render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));

    await waitFor(() => expect(screen.getByText("OLD SNAPSHOT RESPONSE")).toBeTruthy());
    expect(screen.queryByRole("dialog", { name: "Kết nối Sidekick" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("region", { name: "Cuộc trò chuyện Sidekick" }).textContent).toContain("câu trả lời từ engine");
    expect(screen.getByText("Engine · trả lời nhanh")).toBeTruthy();
  });

  it("keeps a valid key in React state only for the current mount", () => {
    const first = render(<SidekickPanel snapshot={null} currentPrice={0} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-device-key" } });
    first.rerender(<SidekickPanel snapshot={null} currentPrice={1} />);
    expect((screen.getByLabelText("VietAPI key") as HTMLInputElement).value).toBe("sk-test-device-key");
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));

    expect(localStorage.length).toBe(0);
    expect(screen.getByRole("button", { name: "API đã kết nối" })).toBeTruthy();

    first.unmount();
    render(<SidekickPanel snapshot={null} currentPrice={0} />);
    expect(screen.getByRole("button", { name: "Kết nối API" })).toBeTruthy();
  });

  it("traps dialog focus, locks background scrolling, and restores focus on Escape", () => {
    render(<SidekickPanel snapshot={null} currentPrice={0} />);
    const trigger = screen.getByRole("button", { name: "Kết nối API" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Kết nối Sidekick" });
    const input = screen.getByLabelText("VietAPI key");
    const close = screen.getByRole("button", { name: "Đóng cửa sổ API key" });
    const save = screen.getByRole("button", { name: "Dùng cho phiên này" });
    expect(document.activeElement).toBe(input);
    expect(document.body.style.overflow).toBe("hidden");
    expect(dialog.classList.contains("overflow-y-auto")).toBe(true);

    save.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    close.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(save);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Kết nối Sidekick" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe("");
  });

  it("does not accept an AI question without a current engine snapshot", () => {
    render(<SidekickPanel snapshot={null} currentPrice={0} />);
    expect((screen.getByLabelText("Bạn muốn hỏi thêm điều gì?") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Nhờ AI giải thích" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("explains an invalid key without closing the popup", () => {
    render(<SidekickPanel snapshot={null} currentPrice={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "not-a-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));

    expect(screen.getByRole("alert").textContent).toContain("bắt đầu bằng sk-");
    expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" })).toBeTruthy();
    expect(screen.getByLabelText("VietAPI key").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(screen.getByLabelText("VietAPI key"));
    expect(localStorage.length).toBe(0);
  });

  it("uses native form submission for the API key", () => {
    render(<SidekickPanel snapshot={null} currentPrice={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    const input = screen.getByLabelText("VietAPI key");
    fireEvent.change(input, { target: { value: "sk-form-session-key" } });

    const form = input.closest("form");
    expect(form).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dùng cho phiên này" }).getAttribute("type")).toBe("submit");
    fireEvent.submit(form!);

    expect(screen.queryByRole("dialog", { name: "Kết nối Sidekick" })).toBeNull();
    expect(screen.getByRole("button", { name: "API đã kết nối" })).toBeTruthy();
  });

  it("can verify the selected model through the same-origin connection endpoint before saving", async () => {
    const fetchSpy = vi.fn(async () => jsonApiResponse({ ok: true, model: "claude-sonnet-5" }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={snapshot("snapshot-key-check")} currentPrice={100} model="claude-sonnet-5" />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra kết nối · Claude Sonnet 5" }));

    await waitFor(() => expect(screen.getByText("VietAPI phản hồi tốt với Claude Sonnet 5.")).toBeTruthy());
    expect((fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit])[0]).toBe("/api/sidekick/connection");
    expect((fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit])[1].headers).toEqual({
      "Content-Type": "application/json",
      "X-Sidekick-Provider-Key": "sk-test-session-key",
    });
    const payload = JSON.parse(String((fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit])[1].body));
    expect(payload).toEqual({ model: "claude-sonnet-5" });
    expect(screen.getByRole("dialog", { name: "Kết nối Sidekick" })).toBeTruthy();
  });

  it("distinguishes a model-route failure from an invalid key during connection check", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonApiResponse({ error: "SIDEKICK_MODEL_UNAVAILABLE" }, 502)));
    render(<SidekickPanel snapshot={snapshot("snapshot-key-model-route")} currentPrice={100} model="deepseek-v4-pro" />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-valid-model-route-key" } });
    fireEvent.click(screen.getByRole("button", { name: /Kiểm tra kết nối/ }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("tuyến DeepSeek V4 Pro đang lỗi"));
    expect(screen.getByRole("alert").textContent).not.toContain("từ chối key");
  });

  it("does not let a cancelled connection check overwrite a newer check", async () => {
    const resolvers: Array<(value: ReturnType<typeof jsonApiResponse>) => void> = [];
    const signals: AbortSignal[] = [];
    const fetchSpy = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<ReturnType<typeof jsonApiResponse>>((resolve) => resolvers.push(resolve));
    });
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={snapshot("snapshot-key-race")} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    const input = screen.getByLabelText("VietAPI key");
    fireEvent.change(input, { target: { value: "sk-first-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: /Kiểm tra kết nối/ }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: "sk-second-session-key" } });
    expect(signals[0]?.aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Kiểm tra kết nối/ }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolvers[0](jsonApiResponse({ ok: true, model: "deepseek-v4-flash" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Đang gọi thử VietAPI…" })).toBeTruthy();
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      resolvers[1](jsonApiResponse({ ok: true, model: "deepseek-v4-flash" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText(/VietAPI phản hồi tốt/)).toBeTruthy());
  });

  it("sends a connected key only to the same-origin Sidekick API and never persists it", async () => {
    const fetchSpy = vi.fn(async () => jsonApiResponse({ error: "INVALID_PROVIDER_KEY" }, 401));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={snapshot("snapshot-session-key")} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));
    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect((fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit])[0]).toBe("/api/sidekick/chat");
    expect((fetchSpy.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit])[1].headers).toEqual({
      "Content-Type": "application/json",
      "X-Sidekick-Provider-Key": "sk-test-session-key",
    });
    expect(localStorage.length).toBe(0);
  });

  it("does not blame a valid API key when the server rejects conversation shape", async () => {
    const fetchSpy = vi.fn(async () => jsonApiResponse({ error: "INVALID_REQUEST" }, 400));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={snapshot("snapshot-invalid-conversation")} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-valid-format-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));
    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Giải thích vùng entry" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("lịch sử hội thoại chưa đồng bộ"));
    expect(screen.getByText(/API key không phải nguyên nhân/)).toBeTruthy();
    expect(screen.queryByText("INVALID_REQUEST")).toBeNull();
  });

  it("keeps the grounded engine answer visible when the provider proxy is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonApiResponse({ error: "SIDEKICK_PROVIDER_UNAVAILABLE" }, 502)));
    render(<SidekickPanel snapshot={snapshot("snapshot-fast-fallback")} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));
    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Entry tối ưu ở đâu?" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(screen.getByText("Engine · phản hồi tức thì")).toBeTruthy());
    expect(screen.getByText(/Engine đang theo dõi vùng 100/)).toBeTruthy();
  });

  it("keeps engine output and identifies an upstream model-route failure without blaming the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonApiResponse({ error: "SIDEKICK_MODEL_UNAVAILABLE" }, 502)));
    render(
      <SidekickPanel
        snapshot={snapshot("snapshot-model-unavailable")}
        currentPrice={100}
        providerKey="sk-valid-session-key"
        model="deepseek-v4-pro"
      />,
    );

    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Entry tối ưu đang ở đâu?" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("lỗi tuyến upstream"));
    expect(screen.getByText(/Engine đang theo dõi vùng 100/)).toBeTruthy();
    expect(screen.getByText(/API key không phải nguyên nhân/)).toBeTruthy();
    expect(screen.queryByText(/NVIDIA NIM Error/)).toBeNull();
  });

  it("returns an AI reply through the same-origin chat endpoint and sends prior turns", async () => {
    const marketSnapshot = snapshot("snapshot-stream-chat");
    const candidate = selectCandidate(adaptFourTabSnapshot(marketSnapshot, 100), "PROJECT_PATH", 100);
    if (!candidate) throw new Error("Test fixture must create a Sidekick candidate");
    const projection = buildPricePathProjection(candidate, 100);
    const baseResponse = {
      status: "SUCCESS" as const,
      model: "deepseek-v4-flash" as const,
      snapshotId: marketSnapshot.snapshotId,
      marketFingerprint: buildMarketIdentity(marketSnapshot).fingerprint,
      projectionId: projection.projectionId,
      reasoningObserved: true,
    };
    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(jsonApiResponse({
        ...baseResponse,
        content: "Kết luận: hãy chờ xác nhận.\n\nLý do có thể kiểm chứng\n- Giá đang ở vùng theo dõi.",
      }))
      .mockResolvedValueOnce(jsonApiResponse({
        ...baseResponse,
        content: "Hủy kịch bản khi vùng bảo vệ bị xuyên.",
      }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));
    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Entry ở đâu?" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(screen.getByText(/hãy chờ xác nhận/)).toBeTruthy());
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/sidekick/chat");
    expect(screen.getByText("DeepSeek V4 Flash · VietAPI")).toBeTruthy();
    expect(screen.getByText(/Đã suy luận và đối chiếu với snapshot/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Vậy khi nào hủy?" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));

    const secondPayload = JSON.parse(String((fetchSpy.mock.calls[1][1] as RequestInit).body));
    expect(secondPayload.messages.map((message: { role: string }) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(secondPayload.messages[0].content).toBe("Entry ở đâu?");
    expect(secondPayload.messages[1].content).toContain("hãy chờ xác nhận");
    expect(secondPayload.messages[2].content).toBe("Vậy khi nào hủy?");
    expect((fetchSpy.mock.calls[1][1] as RequestInit).headers).toEqual({
      "Content-Type": "application/json",
      "X-Sidekick-Provider-Key": "sk-test-session-key",
    });
  });

  it("continues a server-backed conversation after adding a session key", async () => {
    const marketSnapshot = snapshot("snapshot-server-to-key");
    const candidate = selectCandidate(adaptFourTabSnapshot(marketSnapshot, 100), "PROJECT_PATH", 100);
    if (!candidate) throw new Error("Test fixture must create a Sidekick candidate");
    const projection = buildPricePathProjection(candidate, 100);
    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(jsonApiResponse({
        status: "SUCCESS",
        model: "deepseek-v4-flash",
        snapshotId: marketSnapshot.snapshotId,
        marketFingerprint: buildMarketIdentity(marketSnapshot).fingerprint,
        projectionId: projection.projectionId,
        content: "Câu trả lời dùng cấu hình server.",
        reasoningObserved: false,
      }))
      .mockResolvedValueOnce(jsonApiResponse({
        status: "SUCCESS",
        model: "deepseek-v4-flash",
        snapshotId: marketSnapshot.snapshotId,
        marketFingerprint: buildMarketIdentity(marketSnapshot).fingerprint,
        projectionId: projection.projectionId,
        content: "Câu trả lời mới dùng API key hợp lệ.",
        reasoningObserved: false,
      }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<SidekickPanel snapshot={marketSnapshot} currentPrice={100} />);

    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Câu hỏi dùng cấu hình server" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));
    await waitFor(() => expect(screen.getByText("Câu trả lời dùng cấu hình server.")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Kết nối API" }));
    fireEvent.change(screen.getByLabelText("VietAPI key"), { target: { value: "sk-test-session-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Dùng cho phiên này" }));
    fireEvent.change(screen.getByLabelText("Bạn muốn hỏi thêm điều gì?"), { target: { value: "Câu hỏi mới sau khi kết nối" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi cho Sidekick" }));

    await waitFor(() => expect(screen.getByText("Câu trả lời mới dùng API key hợp lệ.")).toBeTruthy());
    const chatPayload = JSON.parse(String((fetchSpy.mock.calls[1][1] as RequestInit).body));
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/sidekick/chat");
    expect(chatPayload.messages).toEqual([
      { role: "user", content: "Câu hỏi dùng cấu hình server" },
      { role: "assistant", content: "Câu trả lời dùng cấu hình server." },
      { role: "user", content: "Câu hỏi mới sau khi kết nối" },
    ]);
  });

  it("honors text-only presentation and clears chart scope on unmount", () => {
    const onChartOperations = vi.fn();
    const view = render(
      <SidekickPanel snapshot={snapshot("snapshot-text-only")} currentPrice={100} onChartOperations={onChartOperations} />,
    );
    expect(onChartOperations.mock.calls.some(([operations]) => operations.some((operation: { type: string }) => operation.type === "PROJECTED_PATH"))).toBe(true);

    view.rerender(
      <SidekickPanel snapshot={snapshot("snapshot-text-only")} currentPrice={100} presentationMode="TEXT_ONLY" onChartOperations={onChartOperations} />,
    );
    expect(onChartOperations.mock.calls.at(-1)?.[0]).toEqual([]);

    view.unmount();
    expect(onChartOperations.mock.calls.at(-1)?.[0]).toEqual([{ type: "CLEAR_SIDEKICK_SCOPE" }]);
  });

  it("discards a delayed response after the market identity changes", async () => {
    let resolveFetch: ((value: { ok: boolean; status: number; text: () => Promise<string> }) => void) | undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => {
      resolveFetch = resolve;
    })));
    const onChartOperations = vi.fn();
    const original = snapshot("shared-snapshot");
    const changedMarket = { ...original, symbol: "OTHER/USDT" };
    const view = render(
      <SidekickPanel snapshot={original} currentPrice={100} onChartOperations={onChartOperations} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));
    view.rerender(
      <SidekickPanel snapshot={changedMarket} currentPrice={100} onChartOperations={onChartOperations} />,
    );

    await act(async () => {
      resolveFetch?.({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(response(original, 100)),
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText("OLD SNAPSHOT RESPONSE")).toBeNull();
    const emitted = onChartOperations.mock.calls.flatMap(([operations]) => operations);
    expect(emitted.some((operation) => "label" in operation && operation.label === "OLD_SERVER")).toBe(false);
  });

  it("cancels an in-flight response when the live price changes the route relation", async () => {
    let resolveFetch: ((value: { ok: boolean; status: number; text: () => Promise<string> }) => void) | undefined;
    let requestSignal: AbortSignal | null = null;
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise((resolve) => {
      requestSignal = init?.signal as AbortSignal | null;
      resolveFetch = resolve;
    })));
    const onChartOperations = vi.fn();
    const marketSnapshot = snapshot("same-snapshot");
    const view = render(
      <SidekickPanel snapshot={marketSnapshot} currentPrice={100} onChartOperations={onChartOperations} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI giải thích" }));
    await waitFor(() => expect(requestSignal).not.toBeNull());
    view.rerender(
      <SidekickPanel snapshot={marketSnapshot} currentPrice={101} onChartOperations={onChartOperations} />,
    );
    expect(requestSignal?.aborted).toBe(true);

    await act(async () => {
      resolveFetch?.({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(response(marketSnapshot, 100)),
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText("OLD SNAPSHOT RESPONSE")).toBeNull();
    const emitted = onChartOperations.mock.calls.flatMap(([operations]) => operations);
    expect(emitted.some((operation) => "label" in operation && operation.label === "OLD_SERVER")).toBe(false);
  });

  it("keeps an AI-first request alive while the live price changes", async () => {
    let requestSignal: AbortSignal | null = null;
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise(() => {
      requestSignal = init?.signal as AbortSignal | null;
    })));
    const marketSnapshot = snapshot("ai-live-price");
    const view = render(
      <SidekickPanel snapshot={marketSnapshot} currentPrice={100} workspaceContext={workspace(100)} />,
    );

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "BTC đang thế nào?" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi câu hỏi cho Sidekick/u }));
    await waitFor(() => expect(requestSignal).not.toBeNull());

    view.rerender(
      <SidekickPanel snapshot={marketSnapshot} currentPrice={101} workspaceContext={workspace(101)} />,
    );

    expect(requestSignal?.aborted).toBe(false);
    view.unmount();
  });
});
