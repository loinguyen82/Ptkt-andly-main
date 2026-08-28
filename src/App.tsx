import { lazy, Suspense } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { PortfolioRuntimeProvider } from "@/features/futures-demo/PortfolioRuntimeProvider";
import LivePortfolioTickerBridge from "@/features/futures-demo/LivePortfolioTickerBridge";

const TradingDashboard = lazy(() => import("./pages/TradingDashboard"));

function DashboardFallback() {
  return (
    <main role="status" className="flex min-h-screen items-center justify-center bg-[#0b0e11] px-6 text-sm text-[#848e9c]">
      Đang tải bảng phân tích…
    </main>
  );
}

function App() {
  return (
    <PortfolioRuntimeProvider>
      <LivePortfolioTickerBridge />
      <ErrorBoundary>
        <Suspense fallback={<DashboardFallback />}>
          <TradingDashboard />
        </Suspense>
      </ErrorBoundary>
    </PortfolioRuntimeProvider>
  );
}

export default App;
