import { expect, test } from "@playwright/test";
import { stubBinanceKlines } from "./fixtures/binance-klines";

async function navigateTo(page: import("@playwright/test").Page, label: "Biểu đồ" | "Kế hoạch" | "Sidekick" | "Futures" | "Thị trường" | "Bộ quét" | "Cài đặt") {
  const navigation = page.getByRole("navigation", { name: "Điều hướng chính ứng dụng" });
  const direct = navigation.getByRole("button", { name: label });
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await navigation.getByRole("button", { name: "Mở thêm công cụ" }).click();
  await page.getByRole("menu", { name: "Công cụ khác" }).getByRole("menuitem", { name: label }).click();
}

test("mobile navigation stays fixed and reports the active destination", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "This check covers the mobile bottom navigation.");

  await stubBinanceKlines(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#price-chart-title")).toBeVisible();

  const navigation = page.getByRole("navigation", { name: "Điều hướng chính ứng dụng" });
  const chart = navigation.getByRole("button", { name: "Biểu đồ" });
  const plan = navigation.getByRole("button", { name: "Kế hoạch" });
  const futures = navigation.getByRole("button", { name: "Futures" });
  const market = navigation.getByRole("button", { name: "Thị trường" });
  const scanner = navigation.getByRole("button", { name: "Bộ quét" });
  const sidekick = navigation.getByRole("button", { name: "Sidekick" });
  const settings = navigation.getByRole("button", { name: "Cài đặt" });

  await expect(navigation).toHaveCSS("position", "fixed");
  await expect(navigation).toHaveCSS("bottom", "0px");
  await expect(chart).toHaveAttribute("aria-current", "location");

  await navigateTo(page, "Kế hoạch");
  await expect(plan).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("tabpanel")).toBeVisible();

  await navigateTo(page, "Futures");
  await expect(futures).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "Futures Demo" })).toBeVisible();
  await expect(page.getByText("Paper trading · không gửi lệnh thật tới Binance")).toBeVisible();

  await navigateTo(page, "Thị trường");
  // On mobile, "Thị trường" lives inside the more menu; check the more button
  // carries aria-current and the workspace section is visible instead.
  await expect(navigation.getByRole("button", { name: "Mở thêm công cụ" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("region", { name: "Thị trường" })).toBeVisible();

  await navigateTo(page, "Bộ quét");
  await expect(navigation.getByRole("button", { name: "Mở thêm công cụ" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("region", { name: "Bộ quét", exact: true })).toBeVisible();

  await navigateTo(page, "Sidekick");
  await expect(sidekick).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "Sidekick" })).toBeVisible();

  await navigateTo(page, "Cài đặt");
  await expect(navigation.getByRole("button", { name: "Mở thêm công cụ" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "Cài đặt ứng dụng" })).toBeVisible();
});

test("desktop navigation stays in flow above the workspace", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "This check covers the desktop navigation.");

  await stubBinanceKlines(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const navigation = page.getByRole("navigation", { name: "Điều hướng chính ứng dụng" });

  await expect(navigation).toBeVisible();
  await expect(navigation).toHaveCSS("position", "static");
  await expect(navigation.getByRole("button")).toHaveCount(9);
  await expect(navigation.getByRole("button", { name: "Backtest" })).toBeVisible();

  const [navigationBox, workspaceBox] = await Promise.all([
    navigation.boundingBox(),
    page.locator("#market-chart").boundingBox(),
  ]);

  expect(navigationBox).not.toBeNull();
  expect(workspaceBox).not.toBeNull();
  expect(navigationBox!.y + navigationBox!.height).toBeLessThanOrEqual(workspaceBox!.y);
});