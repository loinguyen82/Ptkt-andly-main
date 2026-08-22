import ErrorBoundary from "./components/ErrorBoundary";
import TradingDashboard from "./pages/TradingDashboard";
import { PortfolioRuntimeProvider } from "@/features/futures-demo/PortfolioRuntimeProvider";

function App() {
  return (
    <PortfolioRuntimeProvider>
      <ErrorBoundary>
        <TradingDashboard />
      </ErrorBoundary>
    </PortfolioRuntimeProvider>
  );
}

export default App;
