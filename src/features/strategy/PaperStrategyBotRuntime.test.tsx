// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PortfolioRuntimeCommandsContext,
  PortfolioRuntimeContext,
} from "@/features/futures-demo/portfolio-runtime-context";
import {
  createDemoFuturesAccount,
  demoAccountMetrics,
  type DemoFuturesAccount,
} from "@/features/futures-demo/demoFuturesEngine";
import type {
  DemoFuturesCommands,
  DemoFuturesController,
} from "@/features/futures-demo/useDemoFutures";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { PaperStrategyBotSession } from "./paperStrategyBotSession";

const mocks = vi.hoisted(() => ({
  evaluateAtClose: vi.fn(),
  executePendingAtNextOpen: vi.fn(),
  loadSession: vi.fn(),
  saveSession: vi.fn(),
  subscribeSession: vi.fn(() => () => undefined),
  updateSession: vi.fn(),
}));

let currentSnapshot: FourTabAnalysisSnapshot | null = null;
const snapshotListeners = new Set<() => void>();

vi.mock("./paperStrategyBot", () => ({
  evaluatePaperStrategyBotAtClose: mocks.evaluateAtClose,
  executePaperStrategyBotPendingAtNextOpen: mocks.executePendingAtNextOpen,
}));

vi.mock("./paperStrategyBotSession", () => ({
  loadPaperStrategyBotSession: mocks.loadSession,
  savePaperStrategyBotSession: mocks.saveSession,
  subscribePaperStrategyBotSession: mocks.subscribeSession,
  updatePaperStrategyBotSession: mocks.updateSession,
}));

vi.mock("@/runtime/four-tab-snapshot-bus", () => ({
  currentFourTabRuntimeSnapshot: () => currentSnapshot,
  subscribeFourTabRuntimeSnapshot: (listener: () => void) => {
    snapshotListeners.add(listener);
    return () => snapshotListeners.delete(listener);
  },
}));

import PaperStrategyBotRuntime from "./PaperStrategyBotRuntime";

function controller(
  account: DemoFuturesAccount,
  commands: DemoFuturesCommands,
): DemoFuturesController {
  return {
    ...commands,
    account,
    metrics: demoAccountMetrics(account),
  };
}

function publishSnapshot(snapshot: FourTabAnalysisSnapshot): void {
  act(() => {
    currentSnapshot = snapshot;
    for (const listener of snapshotListeners) listener();
  });
}

describe("PaperStrategyBotRuntime", () => {
  let session: PaperStrategyBotSession;
  let initialAccount: DemoFuturesAccount;
  let latestAccount: DemoFuturesAccount;
  let commands: DemoFuturesCommands;

  beforeEach(() => {
    mocks.evaluateAtClose.mockReset();
    mocks.executePendingAtNextOpen.mockReset();
    mocks.loadSession.mockReset();
    mocks.saveSession.mockReset();
    mocks.subscribeSession.mockClear();
    mocks.updateSession.mockReset();
    snapshotListeners.clear();

    session = {
      version: 1,
      bot: {
        id: "paper-strategy-bot:test",
        apiSymbol: "BTCUSDT",
        symbol: "BTCUSDT",
        timeframe: "4H",
        configHash: "config:test",
      } as PaperStrategyBotSession["bot"],
      state: {
        botId: "paper-strategy-bot:test",
        configHash: "config:test",
        lastEvaluatedCutoff: 1_000,
      },
      events: [],
      updatedAt: 1_000,
    };
    currentSnapshot = {
      symbol: "BTCUSDT",
      primaryTimeframe: "4H",
      asOfCloseTime: 1_000,
    } as unknown as FourTabAnalysisSnapshot;
    initialAccount = createDemoFuturesAccount();
    latestAccount = initialAccount;

    const runLocalOnlyTransaction: DemoFuturesCommands["runLocalOnlyTransaction"] = (operation) => (
      operation(latestAccount).value
    );
    const placeOrder: DemoFuturesCommands["placeOrder"] = vi.fn(() => "OPEN");
    commands = {
      applyMarketTick: vi.fn(),
      placeOrder,
      cancelOrder: vi.fn(),
      closePosition: vi.fn(),
      runLocalOnlyTransaction,
      resetAccount: vi.fn(),
    };

    mocks.loadSession.mockImplementation(() => session);
    mocks.evaluateAtClose.mockImplementation(() => ({
      state: session.state,
      waitingForExactClosedCandle: false,
    }));
    mocks.updateSession.mockImplementation(() => session);
  });

  afterEach(() => {
    cleanup();
    currentSnapshot = null;
    snapshotListeners.clear();
  });

  it("does not reevaluate a confirmed-close bot when only the paper mark changes", () => {
    const runtime = <PaperStrategyBotRuntime />;
    const renderTree = (account: DemoFuturesAccount) => (
      <PortfolioRuntimeCommandsContext.Provider value={commands}>
        <PortfolioRuntimeContext.Provider value={controller(account, commands)}>
          {runtime}
        </PortfolioRuntimeContext.Provider>
      </PortfolioRuntimeCommandsContext.Provider>
    );

    const view = render(renderTree(initialAccount));
    expect(mocks.evaluateAtClose).toHaveBeenCalledTimes(1);

    latestAccount = {
      ...initialAccount,
      markPrices: {
        ...initialAccount.markPrices,
        BTCUSDT: 101,
      },
    };
    view.rerender(renderTree(latestAccount));

    expect(mocks.evaluateAtClose).toHaveBeenCalledTimes(1);
  });

  it("uses the latest paper account when the confirmed-close snapshot advances", () => {
    render(
      <PortfolioRuntimeCommandsContext.Provider value={commands}>
        <PortfolioRuntimeContext.Provider value={controller(initialAccount, commands)}>
          <PaperStrategyBotRuntime />
        </PortfolioRuntimeContext.Provider>
      </PortfolioRuntimeCommandsContext.Provider>,
    );
    expect(mocks.evaluateAtClose).toHaveBeenCalledTimes(1);

    latestAccount = {
      ...initialAccount,
      markPrices: {
        ...initialAccount.markPrices,
        BTCUSDT: 102,
      },
    };
    publishSnapshot({
      ...currentSnapshot,
      asOfCloseTime: 2_000,
    } as FourTabAnalysisSnapshot);

    expect(mocks.evaluateAtClose).toHaveBeenCalledTimes(2);
    expect(mocks.evaluateAtClose.mock.calls.at(-1)?.[4]).toBe(latestAccount);
  });
});
