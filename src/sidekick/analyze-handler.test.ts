import { afterEach, describe, expect, it, vi } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { handleSidekickAnalyze } from "./analyze-handler";
import { SIDEKICK_MAX_REQUEST_BODY_BYTES, SIDEKICK_RATE_LIMIT_MAX_REQUESTS } from "./config";
import type { SidekickAnalyzeResponse } from "./types";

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

const snapshot = (): FourTabAnalysisSnapshot => {
  const entry = cluster("entry", 100);
  const target = cluster("target", 110);
  const invalidation = cluster("invalid", 90);
  return {
    snapshotId: "snapshot",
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
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "Theo dõi", checkpoint: entry, targetX: target, invalidation }],
      targetX: target,
      invalidation,
    },
  };
};

describe("Sidekick analyze boundary", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    "a",
    "z",
    "az",
    "abcdefghijklmnopqrstuvwxyz",
    "a-z",
  ])("rejects an alphabet-only provider key before any upstream request: %s", async (providerKeyHeader) => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickAnalyze({
      method: "POST",
      providerKeyHeader,
      body: "{}",
    });

    expect(result).toEqual({ status: 400, body: { error: "INVALID_PROVIDER_KEY" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("accepts a-z characters after the required sk- prefix", async () => {
    const providerFetch = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => "invalid test key",
    }));
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickAnalyze({
      method: "POST",
      providerKeyHeader: "sk-abcdefghijklmnopqrstuvwxyz",
      body: JSON.stringify({
        snapshotId: "snapshot",
        task: "PROJECT_PATH",
        currentPrice: 100,
        locale: "vi-VN",
        sourceBundle: { snapshot: snapshot(), candidates: [], calibrationFingerprint: "none" },
      }),
    });

    expect(result).toEqual({ status: 401, body: { error: "INVALID_PROVIDER_KEY" } });
    expect(providerFetch).toHaveBeenCalledTimes(1);
  });

  it("rebuilds candidates from the validated snapshot instead of trusting client candidates", async () => {
    const providerFetch = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify({ choices: [{ message: { content: "{}" } }] }),
      { status: 200 },
    ));
    vi.stubGlobal("fetch", providerFetch);
    const sourceBundle = {
      snapshot: snapshot(),
      candidates: [{ id: "client-invented", snapshotId: "another-market" }],
      calibrationFingerprint: "client-controlled",
      calibratedStats: { winRate: 100 },
    };

    const result = await handleSidekickAnalyze({
      method: "POST",
      providerKeyHeader: "sk-test",
      body: JSON.stringify({
        snapshotId: "snapshot",
        task: "PROJECT_PATH",
        currentPrice: 100,
        locale: "vi-VN",
        sourceBundle,
      }),
    });

    expect(result.status).toBe(200);
    const response = result.body as SidekickAnalyzeResponse;
    expect(response.facts.candidateId).not.toBe("client-invented");
    expect(response.pricePath?.candidateId).toContain("snapshot:PRIMARY:LONG");
    expect(response.machineOutput?.historicalStatsTemplate).toBeUndefined();
    expect(providerFetch).toHaveBeenCalledTimes(2);
  });

  it("rejects an invalid branch route before contacting the provider", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);
    const invalid = snapshot();
    const entry = invalid.decisionScenario.branches![0].checkpoint!;
    const wrongTarget = cluster("wrong-target", 80);
    const sourceBundle = {
      snapshot: {
        ...invalid,
        priceMap: { ...invalid.priceMap, targetX: wrongTarget },
        decisionScenario: {
          ...invalid.decisionScenario,
          targetX: wrongTarget,
          branches: [{ ...invalid.decisionScenario.branches![0], checkpoint: entry, targetX: wrongTarget }],
        },
      },
      candidates: [],
      calibrationFingerprint: "none",
    };

    const result = await handleSidekickAnalyze({
      method: "POST",
      providerKeyHeader: "sk-test",
      body: JSON.stringify({ snapshotId: "snapshot", task: "PROJECT_PATH", currentPrice: 100, locale: "vi-VN", sourceBundle }),
    });

    expect(result).toEqual({ status: 409, body: { error: "SNAPSHOT_NOT_AVAILABLE" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("uses the environment key by default and a request key only for that request", async () => {
    const providerFetch = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify({ choices: [{ message: { content: "{}" } }] }),
      { status: 200 },
    ));
    vi.stubGlobal("fetch", providerFetch);
    const body = JSON.stringify({
      snapshotId: "snapshot",
      task: "PROJECT_PATH",
      currentPrice: 100,
      locale: "vi-VN",
      sourceBundle: { snapshot: snapshot(), candidates: [], calibrationFingerprint: "none" },
    });

    expect((await handleSidekickAnalyze({ method: "POST", environmentKey: "sk-environment", body })).status).toBe(200);
    expect((providerFetch.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe("Bearer sk-environment");

    expect((await handleSidekickAnalyze({ method: "POST", providerKeyHeader: "sk-request", environmentKey: "sk-environment", body })).status).toBe(200);
    expect((providerFetch.mock.calls[2][1]?.headers as Record<string, string>).Authorization).toBe("Bearer sk-request");
  });

  it("accepts only catalog models and forwards the selected model to VietAPI", async () => {
    const providerFetch = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify({ choices: [{ message: { content: "{}" } }] }),
      { status: 200 },
    ));
    vi.stubGlobal("fetch", providerFetch);
    const sourceBundle = { snapshot: snapshot(), candidates: [], calibrationFingerprint: "none" };

    const accepted = await handleSidekickAnalyze({
      method: "POST",
      environmentKey: "sk-environment",
      body: JSON.stringify({ snapshotId: "snapshot", task: "CUSTOM_QUESTION", model: "claude-sonnet-5", userQuestion: "Entry tối ưu ở đâu?", currentPrice: 100, locale: "vi-VN", sourceBundle }),
    });
    expect(accepted.status).toBe(200);
    expect(JSON.parse(String(providerFetch.mock.calls[0][1]?.body)).model).toBe("claude-sonnet-5");
    expect((accepted.body as SidekickAnalyzeResponse).model).toBe("claude-sonnet-5");

    const rejected = await handleSidekickAnalyze({
      method: "POST",
      environmentKey: "sk-environment",
      body: JSON.stringify({ snapshotId: "snapshot", task: "PROJECT_PATH", model: "invented-model", currentPrice: 100, locale: "vi-VN", sourceBundle }),
    });
    expect(rejected).toEqual({ status: 400, body: { error: "INVALID_REQUEST" } });
  });

  it("requires a non-empty custom question before contacting VietAPI", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickAnalyze({
      method: "POST",
      environmentKey: "sk-environment",
      body: JSON.stringify({
        snapshotId: "snapshot",
        task: "CUSTOM_QUESTION",
        userQuestion: "  \n  ",
        currentPrice: 100,
        locale: "vi-VN",
        sourceBundle: { snapshot: snapshot(), candidates: [], calibrationFingerprint: "none" },
      }),
    });

    expect(result).toEqual({ status: 400, body: { error: "INVALID_REQUEST" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("measures the direct request limit in UTF-8 bytes", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickAnalyze({
      method: "POST",
      environmentKey: "sk-environment",
      body: "€".repeat(Math.floor(SIDEKICK_MAX_REQUEST_BODY_BYTES / 2)),
    });

    expect(result).toEqual({ status: 413, body: { error: "PAYLOAD_TOO_LARGE" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("propagates request cancellation to the upstream provider", async () => {
    const providerFetch = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", providerFetch);
    const controller = new AbortController();
    const pending = handleSidekickAnalyze({
      method: "POST",
      environmentKey: "sk-environment",
      signal: controller.signal,
      body: JSON.stringify({
        snapshotId: "snapshot",
        task: "PROJECT_PATH",
        currentPrice: 100,
        locale: "vi-VN",
        sourceBundle: { snapshot: snapshot(), candidates: [], calibrationFingerprint: "none" },
      }),
    });

    await vi.waitFor(() => expect(providerFetch).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(pending).resolves.toEqual({ status: 499, body: { error: "REQUEST_ABORTED" } });
  });

  it("returns a deterministic engine fallback when VietAPI is rate limited", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickAnalyze({
      method: "POST",
      environmentKey: "sk-environment",
      body: JSON.stringify({
        snapshotId: "snapshot",
        task: "PROJECT_PATH",
        currentPrice: 100,
        locale: "vi-VN",
        sourceBundle: { snapshot: snapshot(), candidates: [], calibrationFingerprint: "none" },
      }),
    });

    expect(result.status).toBe(200);
    expect((result.body as SidekickAnalyzeResponse).status).toBe("FALLBACK");
    expect((result.body as SidekickAnalyzeResponse).warnings).toEqual(["VietAPI request failed (429)"]);
    expect(providerFetch).toHaveBeenCalledTimes(1);
  });

  it("bounds requests from one edge client before provider work", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);
    const input = {
      method: "POST",
      environmentKey: "sk-environment",
      clientIdentifier: "rate-test-client",
      body: "{}",
    };

    for (let index = 0; index < SIDEKICK_RATE_LIMIT_MAX_REQUESTS; index += 1) {
      expect((await handleSidekickAnalyze(input)).status).toBe(400);
    }
    expect(await handleSidekickAnalyze(input)).toEqual({ status: 429, body: { error: "SIDEKICK_RATE_LIMITED" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });
});
