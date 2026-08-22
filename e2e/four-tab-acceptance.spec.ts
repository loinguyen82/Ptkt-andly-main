import { expect, test, type Page } from "@playwright/test";
import { stubBinanceKlines } from "./fixtures/binance-klines";

const ALERT_KEY = "spidertrend-confirmed-alerts-v2";
const CONFIRMED_ALERT = {
  id: "BTC/USDT:4H:BULLISH:checkpoint:invalidation:1700000000000",
  scenarioId: "BTC/USDT:4H:BULLISH:checkpoint:invalidation",
  snapshotId: "fixture-snapshot",
  symbol: "BTC/USDT",
  timeframe: "4H",
  confirmedAt: 1_700_000_000_000,
  direction: "BULLISH",
  message: "BTC/USDT 4H · kịch bản tăng đã xác nhận.",
};

const ANALYSIS_TABS = ["Xu hướng", "Mức giá", "Dòng tiền", "Kịch bản"] as const;
const appNavigation = (page: Page) => page.getByRole("navigation", { name: "Điều hướng chính ứng dụng" });

async function navigateTo(page: Page, label: "Biểu đồ" | "Kế hoạch" | "Sidekick" | "Futures" | "Thị trường" | "Bộ quét" | "Cài đặt") {
  const navigation = appNavigation(page);
  const direct = navigation.getByRole("button", { name: label });
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await navigation.getByRole("button", { name: "Mở thêm công cụ" }).click();
  await page.getByRole("menu", { name: "Công cụ khác" }).getByRole("menuitem", { name: label }).click();
}

async function openDashboard(page: Page, fixtureOptions: { bars?: number; delayMs?: number } = {}) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stubBinanceKlines(page, fixtureOptions);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#price-chart-title")).toBeVisible();
  await expect(appNavigation(page).getByRole("button", { name: "Kế hoạch" })).toBeVisible();
  return errors;
}

test.describe("compact analysis navigation acceptance", () => {
  test("AC-07/AC-13: compact analysis tabs switch without runtime errors", async ({ page }) => {
    const errors = await openDashboard(page);
    const plan = appNavigation(page).getByRole("button", { name: "Kế hoạch" });
    await plan.click();
    await expect(plan).toHaveAttribute("aria-current", "location");
    for (const name of ANALYSIS_TABS) {
      const tab = page.getByRole("tab", { name });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
    }
    await expect(page.getByRole("tabpanel", { name: "Kịch bản" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("AC-18/AC-19: display modes remain explicit user choices", async ({ page }) => {
    const errors = await openDashboard(page);
    await navigateTo(page, "Cài đặt");
    await expect(page.getByRole("button", { name: "HIGHLIGHT", exact: true })).toHaveAttribute("aria-pressed", "true");
    for (const mode of ["MINIMAL", "TEXT_ONLY", "HIGHLIGHT"] as const) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await expect(page.getByRole("button", { name: mode, exact: true })).toHaveAttribute("aria-pressed", "true");
    }
    expect(errors).toEqual([]);
  });

  test("AC-01: analysis-source toggle changes analysis only, not chart layers", async ({ page }) => {
    const errors = await openDashboard(page);
    await navigateTo(page, "Cài đặt");
    const summary = page.getByText(/^Kế hoạch đang đọc: /);
    await expect(summary).toContainText("Các mốc theo nhịp giá");

    const fib = page.getByRole("checkbox").nth(1);
    await fib.click();
    await expect(summary).not.toContainText("Các mốc theo nhịp giá");
    await fib.click();
    await expect(summary).toContainText("Các mốc theo nhịp giá");
    expect(errors).toEqual([]);
  });

  test("AC-27: zoom and pan preserve annotations and stay presentation-only", async ({ page }) => {
    const errors = await openDashboard(page);
    await navigateTo(page, "Cài đặt");
    await page.getByRole("button", { name: "Đầy đủ" }).click();
    await navigateTo(page, "Biểu đồ");

    const canvas = page.locator("canvas").first();
    await expect(canvas).toBeVisible();
    const annotations = page.locator("button.pointer-events-auto.absolute");
    const countBefore = await annotations.count();
    const selectedTab = appNavigation(page).getByRole("button", { name: "Biểu đồ" });

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const centerX = box!.x + box!.width / 2;
    const centerY = box!.y + box!.height / 2;
    await page.mouse.move(centerX, centerY);
    await page.mouse.wheel(0, -400);
    await page.mouse.down();
    await page.mouse.move(centerX - 180, centerY);
    await page.mouse.up();

    // Label text may legitimately change: semantic zoom and label-collision
    // resolution re-run on viewport change. The annotation set and the
    // analysis snapshot must not.
    if (countBefore > 0) await expect(annotations).toHaveCount(countBefore);
    await expect(selectedTab).toHaveAttribute("aria-current", "location");
    expect(errors).toEqual([]);
  });

  test("AC-05/AC-06: timeframe switch rebuilds scope and preserves presentation", async ({ page }) => {
    const errors = await openDashboard(page);
    await expect(page.locator("#price-chart-title")).toContainText("Khung 4H");

    await page.getByRole("button", { name: "Khung thời gian 1H" }).click();
    await expect(page.locator("#price-chart-title")).toContainText("Khung 1H");
    await expect(page.getByRole("button", { name: "Khung thời gian 1H" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Khung thời gian 4H" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByLabel("Chế độ biểu đồ: Gọn")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("AC-12: a confirmed lifecycle renders exactly one alert banner", async ({ page, context }) => {
    await context.addInitScript(([key, alert]) => {
      localStorage.setItem(key as string, JSON.stringify([alert]));
    }, [ALERT_KEY, CONFIRMED_ALERT] as const);

    const errors = await openDashboard(page);
    const banner = page.locator('[role="status"]', { hasText: "đã xác nhận" });
    await expect(banner).toHaveCount(1);
    await expect(banner).toContainText(CONFIRMED_ALERT.message);

    await navigateTo(page, "Kế hoạch");
    await expect(banner).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("AC-11/AC-31: walk-forward runs Binance closed candles and can be cancelled", async ({ page }) => {
    test.slow();
    const errors = await openDashboard(page, { delayMs: 500 });
    await navigateTo(page, "Cài đặt");
    await page.locator("summary").filter({ hasText: "Kiểm định và tình trạng dữ liệu" }).click();
    const run = page.getByRole("button", { name: "Bắt đầu xem lại", exact: true });
    await expect(run).toBeEnabled();

    await run.click();
    const stop = page.getByRole("button", { name: "Dừng", exact: true });
    await expect(stop).toBeVisible();
    await stop.evaluate((element: HTMLElement) => element.click());
    await expect(run).toBeEnabled();

    await run.click();
    const report = page.getByText(/\d+ nến đóng · \d+ giai đoạn đã xem|Binance chỉ trả \d+ nến đóng/);
    await expect(report).toBeVisible({ timeout: 75_000 });
    await expect(page.getByText("Hệ thống dùng đoạn trước để lập kế hoạch, rồi xem kế hoạch đó đã đi thế nào ở đoạn sau.")).toBeVisible();
    expect(errors).toEqual([]);
  });
});
