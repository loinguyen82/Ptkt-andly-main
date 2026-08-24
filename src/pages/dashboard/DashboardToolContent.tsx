import { lazy, Suspense, type ReactNode } from "react";
import type { FuturesDemoTabProps } from "@/components/FuturesDemoTab";
import type { SettingsTabProps } from "@/components/SettingsTab";
import type { MarketTabProps, ScannerTabProps } from "@/features/dashboardTabs";
import type { MarketNewsTabProps } from "@/features/market-news/MarketNewsTab";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku/types";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import type { Timeframe } from "@/data/tradingData";

const IchimokuAnalysisPanel = lazy(() => import("@/components/IchimokuAnalysisPanel"));
const FuturesDemoTab = lazy(() => import("@/components/FuturesDemoTab"));
const SettingsTab = lazy(() => import("@/components/SettingsTab"));
const MarketNewsTab = lazy(() => import("@/features/market-news/MarketNewsTab"));
const MarketTab = lazy(() => import("@/features/dashboardTabs").then((module) => ({ default: module.MarketTab })));
const ScannerTab = lazy(() => import("@/features/dashboardTabs").then((module) => ({ default: module.ScannerTab })));
const ScannerStrategySelector = lazy(() => import("@/features/scanner/ScannerStrategySelector"));
const StrategyTesterPanel = lazy(() => import("@/features/strategy/StrategyTesterPanel"));

export type DashboardToolTabId = "market" | "news" | "scanner" | "strategy" | "futures" | "settings";

export interface DashboardMarketToolProps extends Omit<MarketTabProps, "children"> {
  ichimokuSnapshot: IchimokuAnalysisSnapshot | null;
}

export interface DashboardStrategyToolProps {
  contract: BinanceFuturesContract;
  defaultTimeframe: Timeframe;
}

interface DashboardToolContentProps {
  activeTab: DashboardToolTabId;
  market: DashboardMarketToolProps;
  scanner: ScannerTabProps;
  news: MarketNewsTabProps;
  strategy: DashboardStrategyToolProps;
  futures: FuturesDemoTabProps;
  settings: SettingsTabProps;
}

export function ToolPanelFallback() {
  return <div role="status" className="flex min-h-48 items-center justify-center px-4 text-xs text-[#848e9c]">Đang mở công cụ…</div>;
}

function renderTool(
  activeTab: DashboardToolTabId,
  market: DashboardMarketToolProps,
  scanner: ScannerTabProps,
  news: MarketNewsTabProps,
  strategy: DashboardStrategyToolProps,
  futures: FuturesDemoTabProps,
  settings: SettingsTabProps,
): ReactNode {
  switch (activeTab) {
    case "market": {
      const { ichimokuSnapshot, ...marketProps } = market;
      return (
        <MarketTab {...marketProps}>
          <details className="group border border-[#2b3139] bg-[#181a20]">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between px-3 text-xs font-medium text-[#b7bdc6] hover:bg-[#1e2329]">
              Xu hướng nhiều lớp
              <span aria-hidden="true" className="text-base text-[#5e6673] transition-transform group-open:rotate-45">+</span>
            </summary>
            <div className="border-t border-[#2b3139]">
              <Suspense fallback={<ToolPanelFallback />}>
                <IchimokuAnalysisPanel snapshot={ichimokuSnapshot} />
              </Suspense>
            </div>
          </details>
        </MarketTab>
      );
    }
    case "scanner":
      return (
        <>
          <ScannerStrategySelector />
          <ScannerTab {...scanner} />
        </>
      );
    case "strategy":
      return (
        <Suspense fallback={<ToolPanelFallback />}>
          <StrategyTesterPanel contract={strategy.contract} defaultTimeframe={strategy.defaultTimeframe} />
        </Suspense>
      );
    case "news":
      return <MarketNewsTab {...news} />;
    case "futures":
      return <FuturesDemoTab {...futures} />;
    case "settings":
      return <SettingsTab {...settings} />;
  }
}

export default function DashboardToolContent({
  activeTab,
  market,
  scanner,
  news,
  strategy,
  futures,
  settings,
}: DashboardToolContentProps) {
  return (
    <Suspense fallback={<ToolPanelFallback />}>
      {renderTool(activeTab, market, scanner, news, strategy, futures, settings)}
    </Suspense>
  );
}
