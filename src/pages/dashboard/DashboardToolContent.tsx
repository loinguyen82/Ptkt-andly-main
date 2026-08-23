import { lazy, Suspense } from "react";
import IchimokuAnalysisPanel from "@/components/IchimokuAnalysisPanel";
import type { FuturesDemoTabProps } from "@/components/FuturesDemoTab";
import type { SettingsTabProps } from "@/components/SettingsTab";
import {
  MarketTab,
  ScannerTab,
  type MarketTabProps,
  type ScannerTabProps,
} from "@/features/dashboardTabs";
import MarketNewsTab, { type MarketNewsTabProps } from "@/features/market-news/MarketNewsTab";
import SmartWatchlistPanel from "@/features/scanner/SmartWatchlistPanel";
import SmartChecklistPanel from "@/features/strategy/SmartChecklistPanel";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku/types";

const FuturesDemoTab = lazy(() => import("@/components/FuturesDemoTab"));
const SettingsTab = lazy(() => import("@/components/SettingsTab"));

export type DashboardToolTabId = "market" | "news" | "scanner" | "futures" | "settings";

export interface DashboardMarketToolProps extends Omit<MarketTabProps, "children"> {
  ichimokuSnapshot: IchimokuAnalysisSnapshot | null;
}

interface DashboardToolContentProps {
  activeTab: DashboardToolTabId;
  market: DashboardMarketToolProps;
  scanner: ScannerTabProps;
  news: MarketNewsTabProps;
  futures: FuturesDemoTabProps;
  settings: SettingsTabProps;
}

export function ToolPanelFallback() {
  return <div role="status" className="flex min-h-48 items-center justify-center px-4 text-xs text-[#848e9c]">Đang mở công cụ…</div>;
}

export default function DashboardToolContent({
  activeTab,
  market,
  scanner,
  news,
  futures,
  settings,
}: DashboardToolContentProps) {
  switch (activeTab) {
    case "market": {
      const { ichimokuSnapshot, ...marketProps } = market;
      return (
        <MarketTab {...marketProps}>
          <SmartChecklistPanel
            rsi={marketProps.rsi}
            macd={marketProps.macd}
            recentVolume={marketProps.recentVolume}
            averageVolume={marketProps.averageVolume}
            premium={marketProps.premium}
            openInterest={marketProps.openInterest}
            ichimokuSnapshot={ichimokuSnapshot}
          />
          <details className="group border border-[#2b3139] bg-[#181a20]">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between px-3 text-xs font-medium text-[#b7bdc6] hover:bg-[#1e2329]">
              Xu hướng nhiều lớp
              <span aria-hidden="true" className="text-base text-[#5e6673] transition-transform group-open:rotate-45">+</span>
            </summary>
            <div className="border-t border-[#2b3139]"><IchimokuAnalysisPanel snapshot={ichimokuSnapshot} /></div>
          </details>
        </MarketTab>
      );
    }
    case "scanner":
      return (
        <>
          <ScannerTab {...scanner} />
          <SmartWatchlistPanel results={scanner.results} onSelect={scanner.onSelect} />
        </>
      );
    case "news":
      return <MarketNewsTab {...news} />;
    case "futures":
      return (
        <Suspense fallback={<ToolPanelFallback />}>
          <FuturesDemoTab {...futures} />
        </Suspense>
      );
    case "settings":
      return (
        <Suspense fallback={<ToolPanelFallback />}>
          <SettingsTab {...settings} />
        </Suspense>
      );
  }
}
