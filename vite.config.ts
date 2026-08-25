import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { sidekickDevApi } from "./vite-sidekick-dev-api";

function vendorChunk(id: string): string | undefined {
  if (!id.includes("/node_modules/")) return undefined;
  if (id.includes("/node_modules/lightweight-charts/")) return "charts";
  if (
    id.includes("/node_modules/react/")
    || id.includes("/node_modules/react-dom/")
    || id.includes("/node_modules/scheduler/")
  ) return "react-vendor";
  return undefined;
}

export default defineConfig({
  server: {
    host: "::",
    port: 8080,
    proxy: {
      "/api/market-news": {
        target: "https://news.google.com",
        changeOrigin: true,
        rewrite: () => "/rss/search?q=cryptocurrency%20OR%20bitcoin%20OR%20ethereum&hl=vi&gl=VN&ceid=VN:vi",
      },
      "/binance-api": {
        target: "https://data-api.binance.vision",
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/binance-api/, "/api/v3"),
      },
      "/binance-futures-api": {
        target: "https://fapi.binance.com",
        changeOrigin: true,
        rewrite: (requestPath) =>
          requestPath.replace(/^\/binance-futures-api/, "/fapi/v1"),
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
      },
    },
  },
  plugins: [react(), sidekickDevApi()],
  test: {
    exclude: ["e2e/**", "node_modules/**", "dist/**"],
  },
  resolve: {
    alias: [
      {
        find: "@/components/CandlestickChart",
        replacement: path.resolve(__dirname, "./src/components/LiveCandlestickChart.tsx"),
      },
      {
        find: "@/components/TradingHeader",
        replacement: path.resolve(__dirname, "./src/components/LiveTradingHeader.tsx"),
      },
      {
        find: "@/components/SidekickPanel",
        replacement: path.resolve(__dirname, "./src/components/LiveSidekickPanel.tsx"),
      },
      {
        find: "@/components/FourTabAnalysisPanel",
        replacement: path.resolve(__dirname, "./src/components/VisibleFourTabAnalysisPanel.tsx"),
      },
      {
        find: "./dashboard/DashboardToolContent",
        replacement: path.resolve(__dirname, "./src/pages/dashboard/LiveDashboardToolContent.tsx"),
      },
      {
        find: "@",
        replacement: path.resolve(__dirname, "./src"),
      },
    ],
  },
});
