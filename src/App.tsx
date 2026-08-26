import ErrorBoundary from "./components/ErrorBoundary";
import TradingDashboard from "./pages/TradingDashboard";
import { PortfolioRuntimeProvider } from "@/features/futures-demo/PortfolioRuntimeProvider";
import LivePortfolioTickerBridge from "@/features/futures-demo/LivePortfolioTickerBridge";
import PaperStrategyBotRuntime from "@/features/strategy/PaperStrategyBotRuntime";

function App() {
  return (
    <PortfolioRuntimeProvider>
      <LivePortfolioTickerBridge />
      <PaperStrategyBotRuntime />
      <ErrorBoundary>
        <TradingDashboard />
      </ErrorBoundary>
    </PortfolioRuntimeProvider>
  );
}

export default App;
