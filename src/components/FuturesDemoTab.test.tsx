// @vitest-environment jsdom
import { useEffect } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PortfolioRuntimeProvider,
} from "@/features/futures-demo/PortfolioRuntimeProvider";
import { usePortfolioRuntime, usePortfolioRuntimeCommands } from "@/features/futures-demo/portfolio-runtime-context";
import { useDemoFutures, type DemoFuturesController } from "@/features/futures-demo/useDemoFutures";
import type { TradePlanDemoPrefill } from "@/features/trade-plan/planViewModel";
import FuturesDemoTab from "./FuturesDemoTab";

const defaultProps = {
  apiSymbol: "BTCUSDT",
  displaySymbol: "BTC/USDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  markPrice: 100,
  pricePrecision: 2,
};

function FuturesDemoHarness(props: typeof defaultProps & { planPrefill?: TradePlanDemoPrefill }) {
  const demo = useDemoFutures(props.apiSymbol, props.markPrice);
  return <FuturesDemoTab {...props} demo={demo} />;
}

function DemoLifecycleHarness({
  visible,
  markPrice,
  onController,
}: {
  visible: boolean;
  markPrice: number;
  onController: (controller: DemoFuturesController) => void;
}) {
  return (
    <PortfolioRuntimeProvider>
      <DemoLifecycleContent visible={visible} markPrice={markPrice} onController={onController} />
    </PortfolioRuntimeProvider>
  );
}

function DemoLifecycleContent({
  visible,
  markPrice,
  onController,
}: {
  visible: boolean;
  markPrice: number;
  onController: (controller: DemoFuturesController) => void;
}) {
  const demo = usePortfolioRuntime();
  const { applyMarketTick } = demo;
  useEffect(() => onController(demo), [demo, onController]);
  useEffect(() => {
    applyMarketTick(defaultProps.apiSymbol, markPrice);
  }, [applyMarketTick, markPrice]);
  return visible ? <FuturesDemoTab {...defaultProps} markPrice={markPrice} /> : null;
}

function RuntimeCommandConsumer({ onRender }: { onRender: () => void }) {
  onRender();
  usePortfolioRuntimeCommands();
  return null;
}

function RuntimeAccountConsumer({
  onRender,
  onController,
}: {
  onRender: () => void;
  onController: (controller: DemoFuturesController) => void;
}) {
  const demo = usePortfolioRuntime();
  onRender();
  onController(demo);
  return null;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Futures Demo tab", () => {
  it("does not rerender command-only consumers when the paper account changes", async () => {
    let latest: DemoFuturesController | undefined;
    let commandRenders = 0;
    let accountRenders = 0;

    render(
      <PortfolioRuntimeProvider>
        <RuntimeCommandConsumer onRender={() => { commandRenders += 1; }} />
        <RuntimeAccountConsumer
          onRender={() => { accountRenders += 1; }}
          onController={(controller) => { latest = controller; }}
        />
      </PortfolioRuntimeProvider>,
    );

    await waitFor(() => expect(latest).toBeDefined());
    act(() => {
      latest!.placeOrder({
        symbol: "BTCUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "CROSS",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        now: 1,
      });
    });
    await waitFor(() => expect(latest?.account.positions).toHaveLength(1));

    const commandRendersBeforeTick = commandRenders;
    const accountRendersBeforeTick = accountRenders;
    act(() => latest!.applyMarketTick("BTCUSDT", 101));
    await waitFor(() => expect(latest?.account.markPrices.BTCUSDT).toBe(101));

    expect(commandRenders).toBe(commandRendersBeforeTick);
    expect(accountRenders).toBeGreaterThan(accountRendersBeforeTick);
  });

  it("only copies a trade plan into the form and never opens a position automatically", async () => {
    let latest: DemoFuturesController | undefined;
    const prefill: TradePlanDemoPrefill = { id: "plan-event:00000001", side: "SHORT", entryPrice: 101, takeProfit: 92, stopLoss: 107 };
    // The prefill preserves the normal submit path and never calls placeOrder.
    function PrefilledHarness() {
      const demo = useDemoFutures(defaultProps.apiSymbol, defaultProps.markPrice);
      useEffect(() => { latest = demo; }, [demo]);
      return <FuturesDemoTab {...defaultProps} demo={demo} planPrefill={prefill} />;
    }
    render(<PrefilledHarness />);

    await waitFor(() => expect((screen.getByLabelText("Giá Limit") as HTMLInputElement).value).toBe("101.00"));
    expect((screen.getByLabelText("Giá chốt lời") as HTMLInputElement).value).toBe("92.00");
    expect((screen.getByLabelText("Giá dừng lỗ") as HTMLInputElement).value).toBe("107.00");
    expect(latest?.account.positions).toHaveLength(0);
  });

  it("keeps wallet history across remounts and shows trades from every market", async () => {
    let latest: DemoFuturesController | undefined;
    const view = render(<DemoLifecycleHarness visible markPrice={100} onController={(controller) => { latest = controller; }} />);

    await waitFor(() => expect(latest).toBeDefined());
    act(() => {
      latest!.placeOrder({
        symbol: "BTCUSDT", side: "LONG", type: "MARKET", marginMode: "CROSS", leverage: 2, margin: 100, markPrice: 100, now: 1,
      });
    });
    await waitFor(() => expect(latest?.account.positions).toHaveLength(1));
    act(() => latest!.closePosition(latest!.account.positions[0].id, 101, "MANUAL"));
    await waitFor(() => expect(latest?.account.trades).toHaveLength(1));
    act(() => {
      latest!.placeOrder({
        symbol: "ETHUSDT", side: "LONG", type: "MARKET", marginMode: "CROSS", leverage: 2, margin: 100, markPrice: 100, now: 2,
      });
    });
    await waitFor(() => expect(latest?.account.positions).toHaveLength(1));
    act(() => latest!.closePosition(latest!.account.positions[0].id, 99, "MANUAL"));
    await waitFor(() => expect(latest?.account.trades).toHaveLength(2));
    view.unmount();
    render(<FuturesDemoHarness {...defaultProps} />);
    fireEvent.click(screen.getByRole("tab", { name: /Lịch sử/ }));

    expect(screen.getByRole("tab", { name: "Lịch sử (2)" })).toBeTruthy();
    expect(screen.getByText(/BTCUSDT · LONG/)).toBeTruthy();
    expect(screen.getByText(/ETHUSDT · LONG/)).toBeTruthy();
  });

  it("opens a paper position while clearly keeping the account in demo mode", async () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    expect(screen.getByRole("heading", { name: "Futures Demo" })).toBeTruthy();
    expect(screen.getByText("Paper trading · không gửi lệnh thật tới Binance")).toBeTruthy();
    expect(screen.getByText("Tiền demo")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Tiền ký quỹ demo"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Mở Long demo" }));

    expect((await screen.findByRole("status")).textContent).toContain("Đã mở LONG demo tại 100.00");
    expect(screen.getByText("LONG · 20x")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Đóng vị thế" })).toBeTruthy();
  });

  it.each([
    ["Giá chốt lời", "Giá chốt lời không hợp lệ"],
    ["Giá dừng lỗ", "Giá dừng lỗ không hợp lệ"],
  ])("rejects nonnumeric text in %s instead of treating it as empty", (fieldLabel, errorText) => {
    render(<FuturesDemoHarness {...defaultProps} />);

    const input = screen.getByLabelText(fieldLabel);
    fireEvent.change(input, { target: { value: "không-phải-số" } });
    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(new RegExp(errorText)).textContent).toContain(errorText);
    expect(screen.queryByText("LONG · 20x")).toBeNull();
  });

  it("rejects a nonnumeric Limit price with an inline accessible error", () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    fireEvent.click(screen.getByRole("button", { name: "Limit" }));
    const input = screen.getByLabelText("Giá Limit");
    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(/Giá Limit không hợp lệ/)).toBeTruthy();
    expect(screen.queryByText(/LONG · Limit/)).toBeNull();
  });

  it("prevents orders while the mark price is invalid", () => {
    render(<FuturesDemoHarness {...defaultProps} markPrice={Number.NaN} />);

    const submitButton = screen.getByRole("button", { name: "Mở Long demo" }) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(true);
    expect(submitButton.getAttribute("aria-describedby")).toBe("futures-demo-mark-price-error");
    expect(screen.getByRole("alert").textContent).toContain("Chưa có giá thị trường hợp lệ");

    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));
    expect(screen.queryByText("LONG · 20x")).toBeNull();
  });

  it("does not present one USDT demo wallet as usable USDC collateral", () => {
    render(<FuturesDemoHarness {...defaultProps} apiSymbol="BTCUSDC" displaySymbol="BTC/USDC" quoteAsset="USDC" />);

    const submitButton = screen.getByRole("button", { name: "Mở Long demo" }) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(true);
    expect(submitButton.getAttribute("aria-describedby")).toBe("futures-demo-margin-asset-error");
    expect(screen.getByRole("alert").textContent).toContain("chỉ hỗ trợ ký quỹ USDT");
    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));
    expect(screen.queryByText("LONG · 20x")).toBeNull();
  });

  it("continues processing TP/SL after the Futures tab itself unmounts", async () => {
    let latest: DemoFuturesController | undefined;
    const view = render(<DemoLifecycleHarness visible markPrice={100} onController={(controller) => { latest = controller; }} />);

    fireEvent.change(screen.getByLabelText("Giá dừng lỗ"), { target: { value: "95" } });
    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));
    await waitFor(() => expect(latest?.account.positions).toHaveLength(1));

    view.rerender(<DemoLifecycleHarness visible={false} markPrice={94} onController={(controller) => { latest = controller; }} />);
    await waitFor(() => {
      expect(latest?.account.positions).toHaveLength(0);
      expect(latest?.account.trades[0]?.reason).toBe("STOP_LOSS");
    });
  });

  it("submits through the form path used by the Enter key", async () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    const form = screen.getByRole("form", { name: "Đặt lệnh Futures Demo" });
    const submitButton = screen.getByRole("button", { name: "Mở Long demo" });
    expect(submitButton.getAttribute("type")).toBe("submit");

    fireEvent.submit(form);

    expect((await screen.findByRole("status")).textContent).toContain("Đã mở LONG demo tại 100.00");
    expect(screen.getByText("LONG · 20x")).toBeTruthy();
  });

  it("explains and displays distinct Cross and Isolated liquidation semantics", async () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    expect(screen.getByText("Dùng equity khả dụng chung cho mọi vị thế Cross.")).toBeTruthy();
    expect(screen.getByText("Theo equity chung")).toBeTruthy();

    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));
    await screen.findByRole("status");
    expect(screen.getByText("Ngưỡng Cross")).toBeTruthy();
    expect(screen.getByText("Không có ngưỡng")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Isolated" }));
    expect(screen.getByText("Rủi ro giới hạn trong ký quỹ của vị thế này.")).toBeTruthy();
    expect(screen.getByText("95.50")).toBeTruthy();
  });

  it("renders the Binance-style market strip and paper depth context", () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    expect(screen.getByLabelText("Futures market summary")).toBeTruthy();
    expect(screen.getByLabelText("Paper order book")).toBeTruthy();
    const summary = screen.getByLabelText("Futures market summary");
    expect(within(summary).getByText("Mark price")).toBeTruthy();
    expect(within(summary).getByText("Index price")).toBeTruthy();
    expect(within(summary).getByText("Funding rate")).toBeTruthy();
    expect(screen.getByText("Paper depth · không phát sinh khớp lệnh thật")).toBeTruthy();
  });

  it("reveals Binance conditional-order controls without losing the accessible form path", () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    fireEvent.click(screen.getByRole("button", { name: "Stop Limit" }));
    expect(screen.getByLabelText("Time in force")).toBeTruthy();
    expect(screen.getByLabelText("Working type")).toBeTruthy();
    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(screen.getAllByRole("textbox").length).toBeGreaterThanOrEqual(5);
  });

  it("surfaces the engine's directional TP validation error", async () => {
    render(<FuturesDemoHarness {...defaultProps} />);

    fireEvent.change(screen.getByLabelText("Giá chốt lời"), { target: { value: "90" } });
    fireEvent.submit(screen.getByRole("form", { name: "Đặt lệnh Futures Demo" }));

    expect((await screen.findByRole("alert")).textContent).toContain("TP của lệnh Long phải cao hơn giá vào.");
    expect(screen.queryByText("LONG · 20x")).toBeNull();
  });
});
