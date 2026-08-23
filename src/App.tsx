import ErrorBoundary from "./components/ErrorBoundary";
import TradingDashboard from "./pages/TradingDashboard";
import { PortfolioRuntimeProvider } from "@/features/futures-demo/PortfolioRuntimeProvider";
import LivePortfolioTickerBridge from "@/features/futures-demo/LivePortfolioTickerBridge";

function App() {
  return (
    <PortfolioRuntimeProvider>
      <LivePortfolioTickerBridge />
      <ErrorBoundary>
        <TradingDashboard />
      </ErrorBoundary>
    </PortfolioRuntimeProvider>
  );
}

export default App;
