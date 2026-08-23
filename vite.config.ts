import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { sidekickDevApi } from "./vite-sidekick-dev-api";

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
        manualChunks: {
          charts: ["lightweight-charts"],
        },
      },
    },
  },
  plugins: [react(), sidekickDevApi()],
  test: {
    exclude: ["e2e/**", "node_modules/**", "dist/**"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      reportOnFailure: true,
      include: [
        "src/api/binanceFutures.ts",
        "src/features/market/useMarketData.ts",
        "src/features/market/useMarketDataSeries.ts",
        "src/features/market/useMtfMarketData.ts",
      ],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
