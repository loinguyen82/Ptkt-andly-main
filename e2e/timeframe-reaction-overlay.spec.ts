import { expect, test } from "@playwright/test";
import { stubBinanceKlines } from "./fixtures/binance-klines";

test("selected timeframe Long Short levels are mirrored onto the chart", async ({ page }) => {
  await stubBinanceKlines(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const chart = page.locator("#market-chart");
  const timeframeNav = page.getByRole("navigation", { name: "Chọn khung thời gian" });
  await expect(chart).toBeVisible();
  await expect(timeframeNav).toBeVisible();

  const selected = timeframeNav.locator('[aria-pressed="true"]').first();
  await expect(selected).toBeVisible();

  // The bridge reads the same accessible label that TimeframeSelector builds
  // from its reaction-engine metrics. Pin deterministic values here so this
  // browser test checks the chart mirroring independently from engine scoring.
  await selected.evaluate((element) => {
    element.setAttribute(
      "aria-label",
      "Khung thời gian 4H. Mốc Short 150.25. Mốc Long 118.75.",
    );
  });

  const overlay = chart.locator(".ptkt-reaction-chart-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(".ptkt-reaction-chart-badge")).toHaveCount(2);
  await expect(overlay).toContainText("Short 4H");
  await expect(overlay).toContainText("150.25");
  await expect(overlay).toContainText("Long 4H");
  await expect(overlay).toContainText("118.75");

  await expect(overlay.locator(".ptkt-reaction-chart-badge--short .ptkt-reaction-chart-badge__value"))
    .toHaveCSS("color", "rgb(246, 70, 93)");
  await expect(overlay.locator(".ptkt-reaction-chart-badge--long .ptkt-reaction-chart-badge__value"))
    .toHaveCSS("color", "rgb(14, 203, 129)");
});
