import { expect, test } from "@playwright/test";
import { stubBinanceKlines } from "./fixtures/binance-klines";

test("probe2: network + snapshot", async ({ page }) => {
  const failed: string[] = [];
  const statuses = new Map<string, number>();
  page.on("requestfailed", (r) => failed.push(`${r.url().slice(0, 100)} :: ${r.failure()?.errorText}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    const key = u.pathname.split("/").slice(0, 4).join("/");
    if (u.pathname.includes("binance") || u.pathname.includes("api")) statuses.set(`${key} -> ${r.status()}`, (statuses.get(`${key} -> ${r.status()}`) ?? 0) + 1);
  });
  await stubBinanceKlines(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#price-chart-title")).toBeVisible();
  await page.waitForTimeout(8000);
  console.log("=== statuses ===");
  for (const [k, v] of statuses) console.log(`  ${k} x${v}`);
  console.log("=== failed ===");
  failed.slice(0, 10).forEach((f) => console.log("  " + f));
  const body = await page.locator("body").innerText();
  console.log("TITLE=" + await page.locator("#price-chart-title").innerText());
  console.log("LOADING=" + body.includes("Đang cập nhật dữ liệu Binance"));
  console.log("ANNOT=" + await page.locator("button.pointer-events-auto.absolute").count());
});
