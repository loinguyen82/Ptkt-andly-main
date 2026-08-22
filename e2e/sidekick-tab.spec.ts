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

test.describe("sidekick tab navigation", () => {
  test("can leave the Sidekick tab and return to a previous tab", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await stubBinanceKlines(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#price-chart-title")).toBeVisible();
    const navigation = page.getByRole("navigation", { name: "Điều hướng chính ứng dụng" });

    await navigateTo(page, "Kế hoạch");
    await expect(navigation.getByRole("button", { name: "Kế hoạch" })).toHaveAttribute("aria-current", "location");

    await navigateTo(page, "Sidekick");
    await expect(navigation.getByRole("button", { name: "Sidekick" })).toHaveAttribute("aria-current", "location");
    await expect(page.getByRole("heading", { name: /Sidekick/ })).toBeVisible();

    // The bottom navigation stays mounted so the user is never trapped in Sidekick.
    await navigateTo(page, "Kế hoạch");
    await expect(navigation.getByRole("button", { name: "Kế hoạch" })).toHaveAttribute("aria-current", "location");
    await expect(navigation.getByRole("button", { name: "Sidekick" })).not.toHaveAttribute("aria-current", "location");

    expect(errors).toEqual([]);
  });

  test("keeps the API key in the current page session only", async ({ page }) => {
    await stubBinanceKlines(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await navigateTo(page, "Cài đặt");
    await page.locator("summary").filter({ hasText: "Kết nối Sidekick" }).click();
    await page.getByRole("button", { name: "Kết nối API" }).click();
    await page.getByLabel("VietAPI key").fill("sk-e2e-device-key");
    await page.getByRole("button", { name: "Dùng cho phiên này" }).click();
    await expect(page.getByRole("button", { name: "Quản lý kết nối" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("spidertrend-sidekick-provider-key-v1"))).toBeNull();

    await page.reload({ waitUntil: "domcontentloaded" });
    await navigateTo(page, "Cài đặt");
    await page.locator("summary").filter({ hasText: "Kết nối Sidekick" }).click();
    await expect(page.getByRole("button", { name: "Kết nối API" })).toBeVisible();
  });
});
