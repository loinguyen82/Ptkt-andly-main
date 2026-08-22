import { expect, test } from "@playwright/test";
import { stubBinanceKlines } from "./fixtures/binance-klines";

test("probe: fixture drives an actionable scenario", async ({ page }) => {
  let fulfilled = 0;
  const bodies: string[] = [];
  page.on("response", async (response) => {
    if (!response.url().includes("klines")) return;
    fulfilled += 1;
    if (bodies.length < 2) {
      const text = await response.text().catch(() => "<unreadable>");
      bodies.push(`${response.status()} len=${text.length} head=${text.slice(0, 120)}`);
    }
  });
  await stubBinanceKlines(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#price-chart-title")).toBeVisible();
  await page.waitForTimeout(6000);

  const body = await page.locator("body").innerText();
  console.log("klineResponses=" + fulfilled);
  bodies.forEach((entry) => console.log("  " + entry));
  console.log("scenario=" + (body.match(/Đang \w+ kịch bản[^\n]*/)?.[0] ?? "none"));
  console.log("hint=" + (body.match(/Hệ thống dùng đoạn trước để lập kế hoạch[^\n]*/)?.[0] ?? "none"));
  console.log("coverage=" + (body.match(/Đang đọc các khung [^\n]*/)?.[0] ?? "none"));
  console.log("price=" + (body.match(/BTC\/USDT · [\d,.]+/)?.[0] ?? "none"));
  await page.getByRole("navigation", { name: "Điều hướng chính ứng dụng" }).getByRole("button", { name: "Cài đặt" }).click();
  await page.locator("summary").filter({ hasText: "Kiểm định và tình trạng dữ liệu" }).click();
  console.log("runEnabled=" + await page.getByRole("button", { name: "Bắt đầu xem lại", exact: true }).isEnabled());
});
