import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import type { TradingPair } from "@/data/tradingData";
import { ChevronDown, Loader2, RefreshCw, Search, Wifi } from "lucide-react";
import { MARKET_FEED_STALE_AFTER_MS, marketFeedStatus } from "@/features/market/market-feed-status";

const MAX_RENDERED_CONTRACTS = 80;

interface TradingHeaderProps {
  contracts: BinanceFuturesContract[];
  selectedContract: BinanceFuturesContract;
  selectedPair: TradingPair;
  onSelectContract: (contract: BinanceFuturesContract) => void;
  showPairSelector: boolean;
  onTogglePairSelector: () => void;
  contractsLoading: boolean;
  contractsError?: string;
  onRetryContracts: () => void;
  marketLoading?: boolean;
  marketError?: string;
  socketConnected?: boolean;
  lastUpdated?: number;
  onOpenChart?: () => void;
}

function normalizeSearch(value: string) {
  return value.toUpperCase().replace(/[\s/_.-]+/g, "");
}

function formatPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

function contractOptionId(apiSymbol: string): string {
  return `trading-pair-option-${apiSymbol.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

export default function TradingHeader({
  contracts,
  selectedContract,
  selectedPair,
  onSelectContract,
  showPairSelector,
  onTogglePairSelector,
  contractsLoading,
  contractsError,
  onRetryContracts,
  marketLoading = true,
  marketError,
  socketConnected = false,
  lastUpdated,
  onOpenChart,
}: TradingHeaderProps) {
  const [query, setQuery] = useState("");
  const [quoteFilter, setQuoteFilter] = useState<"ALL" | "USDT" | "USDC">("USDT");
  const [activeOptionIndex, setActiveOptionIndex] = useState(-1);
  const [, setFeedStatusRevision] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!showPairSelector) {
      setQuery("");
      return;
    }
    setQuoteFilter(selectedContract.quoteAsset === "USDT" || selectedContract.quoteAsset === "USDC" ? selectedContract.quoteAsset : "ALL");
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [selectedContract.quoteAsset, showPairSelector]);

  const filteredContracts = useMemo(() => {
    const needle = normalizeSearch(query);
    return contracts.filter((contract) => {
      if (quoteFilter !== "ALL" && contract.quoteAsset !== quoteFilter) return false;
      if (!needle) return true;
      return [contract.apiSymbol, contract.displaySymbol, contract.baseAsset, contract.quoteAsset]
        .some((value) => normalizeSearch(value).includes(needle));
    });
  }, [contracts, query, quoteFilter]);

  const renderedContracts = useMemo(
    () => filteredContracts.slice(0, MAX_RENDERED_CONTRACTS),
    [filteredContracts],
  );
  const hiddenResultCount = Math.max(0, filteredContracts.length - renderedContracts.length);
  const bullish = selectedPair.bullish >= selectedPair.bearish;
  const signalLabel = selectedPair.signal === "Long" ? "Thiên hướng mua" : selectedPair.signal === "Short" ? "Thiên hướng bán" : "Đang trung tính";
  const feedStatus = marketFeedStatus({ loading: marketLoading, error: marketError, socketConnected, lastUpdated });
  const feedStatusClass = feedStatus.tone === "positive" ? "text-[#0ecb81]" : feedStatus.tone === "warning" ? "text-[#fcd535]" : feedStatus.tone === "negative" ? "text-[#f6465d]" : "text-[#848e9c]";
  const feedStatusDescription = lastUpdated === undefined ? feedStatus.label : `${feedStatus.label} · cập nhật ${new Date(lastUpdated).toLocaleTimeString("vi-VN")}`;

  useEffect(() => {
    if (lastUpdated === undefined || !Number.isFinite(lastUpdated)) return;
    const delay = Math.max(0, MARKET_FEED_STALE_AFTER_MS - (Date.now() - lastUpdated)) + 1;
    const timer = window.setTimeout(() => setFeedStatusRevision((revision) => revision + 1), delay);
    return () => window.clearTimeout(timer);
  }, [lastUpdated]);

  useEffect(() => {
    if (!showPairSelector) {
      setActiveOptionIndex(-1);
      return;
    }
    const selectedIndex = renderedContracts.findIndex(
      (contract) => contract.apiSymbol === selectedContract.apiSymbol,
    );
    setActiveOptionIndex(selectedIndex >= 0 ? selectedIndex : renderedContracts.length > 0 ? 0 : -1);
    optionRefs.current = optionRefs.current.slice(0, renderedContracts.length);
  }, [renderedContracts, selectedContract.apiSymbol, showPairSelector]);

  const restoreTriggerFocus = () => {
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const closePairSelector = () => {
    if (showPairSelector) onTogglePairSelector();
    restoreTriggerFocus();
  };

  const selectContract = (nextContract: BinanceFuturesContract) => {
    onSelectContract(nextContract);
    if (showPairSelector) onTogglePairSelector();
    restoreTriggerFocus();
  };

  const focusOption = (index: number) => {
    if (renderedContracts.length === 0) return;
    const nextIndex = (index + renderedContracts.length) % renderedContracts.length;
    setActiveOptionIndex(nextIndex);
    window.requestAnimationFrame(() => optionRefs.current[nextIndex]?.focus());
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(activeOptionIndex >= 0 ? activeOptionIndex : 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(activeOptionIndex >= 0 ? activeOptionIndex : renderedContracts.length - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(renderedContracts.length - 1);
    } else if (event.key === "Enter") {
      const activeContract = renderedContracts[activeOptionIndex];
      if (!activeContract) return;
      event.preventDefault();
      selectContract(activeContract);
    }
  };

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(renderedContracts.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      selectContract(renderedContracts[activeOptionIndex] ?? renderedContracts[index]);
    }
  };

  return (
    <header className="ui-header-motion relative z-40 bg-[#181a20]" onClick={(event) => event.stopPropagation()}>
      <div className="flex h-12 items-center border-b border-[#2b3139] px-3 sm:h-14 sm:px-4 lg:px-5">
        <a
          href="#market-chart"
          onClick={(event) => {
            if (!onOpenChart) return;
            event.preventDefault();
            onOpenChart();
          }}
          className="flex flex-none items-center gap-2.5"
          aria-label="SpiderTrade - về biểu đồ"
        >
          <span aria-hidden="true" className="flex h-7 w-7 rotate-45 items-center justify-center rounded-[5px] bg-[#fcd535] sm:h-8 sm:w-8">
            <span className="-rotate-45 text-[11px] font-black text-[#181a20]">S</span>
          </span>
          <span className="text-sm font-semibold tracking-tight text-[#eaecef] sm:text-base">SpiderTrade</span>
        </a>

        <div className="ml-auto flex items-center">
          <span role="status" aria-label={feedStatusDescription} title={feedStatusDescription} className={`inline-flex items-center gap-1.5 px-2 text-[10px] sm:text-xs ${feedStatusClass}`}>
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{feedStatus.label}</span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 border-b border-[#2b3139] px-3 py-3 sm:grid-cols-[minmax(190px,1.2fr)_1fr_2fr] sm:items-center sm:px-4 lg:px-5">
        <div className="flex min-w-0 items-center">
          <button
            ref={triggerRef}
            type="button"
            onClick={onTogglePairSelector}
            onKeyDown={(event) => {
              if (event.key === "Escape" && showPairSelector) {
                event.preventDefault();
                closePairSelector();
              }
            }}
            aria-haspopup="listbox"
            aria-expanded={showPairSelector}
            aria-controls="trading-pair-listbox"
            className="flex min-w-0 items-center gap-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fcd535]"
          >
            <span className="truncate text-base font-semibold text-[#eaecef] sm:text-lg">{selectedContract.baseAsset}{selectedContract.quoteAsset}</span>
            <span className="rounded-[3px] bg-[#2b3139] px-1.5 py-0.5 text-[9px] font-medium text-[#b7bdc6]">PERP</span>
            {contractsLoading ? <Loader2 className="h-4 w-4 animate-spin text-[#848e9c]" aria-label="Đang cập nhật thị trường" /> : <ChevronDown className={`h-4 w-4 text-[#848e9c] transition-transform ${showPairSelector ? "rotate-180" : ""}`} aria-hidden="true" />}
          </button>
        </div>

        <div className="text-right sm:text-left">
          <p key={`${selectedContract.apiSymbol}:${selectedPair.currentPrice}`} className={`ui-value-update font-mono text-xl font-semibold leading-none sm:text-2xl ${bullish ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{formatPrice(selectedPair.currentPrice)}</p>
          <p className="mt-1 text-[10px] text-[#848e9c]">Giá gần nhất · {selectedContract.quoteAsset}</p>
        </div>

        <dl className="col-span-2 grid grid-cols-4 gap-3 border-t border-[#2b3139] pt-3 text-[10px] sm:col-span-1 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
          <div>
            <dt className="text-[#5e6673]">Vùng thấp</dt>
            <dd className="mt-1 truncate font-mono text-[11px] text-[#b7bdc6]">{formatPrice(selectedPair.buyPrice)}</dd>
          </div>
          <div>
            <dt className="text-[#5e6673]">Vùng cao</dt>
            <dd className="mt-1 truncate font-mono text-[11px] text-[#b7bdc6]">{formatPrice(selectedPair.sellPrice)}</dd>
          </div>
          <div>
            <dt className="text-[#5e6673]">Nghiêng mua</dt>
            <dd className="mt-1 font-mono text-[11px] text-[#0ecb81]">{selectedPair.bullish}%</dd>
          </div>
          <div>
            <dt className="text-[#5e6673]">Nghiêng bán</dt>
            <dd className="mt-1 font-mono text-[11px] text-[#f6465d]">{selectedPair.bearish}%</dd>
          </div>
        </dl>
      </div>

      <div className="flex items-center justify-between border-b border-[#2b3139] bg-[#111318] px-3 py-1.5 sm:px-4 lg:px-5">
        <p className={`text-[10px] font-medium ${selectedPair.signal === "Long" ? "text-[#0ecb81]" : selectedPair.signal === "Short" ? "text-[#f6465d]" : "text-[#fcd535]"}`}>{signalLabel}</p>
        <p className="text-[10px] text-[#5e6673]">USDⓈ-M Futures · Phân tích, không đặt lệnh</p>
      </div>

      {showPairSelector && (
        <section
          id="trading-pair-selector"
          aria-label="Chọn thị trường Binance Futures"
          aria-busy={contractsLoading}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closePairSelector();
            }
          }}
          className="absolute left-2 right-2 top-full z-50 overflow-hidden border border-[#2b3139] bg-[#1e2329] shadow-2xl sm:left-4 sm:right-auto sm:w-[420px]"
        >
          <div className="border-b border-[#2b3139] p-3">
            <label htmlFor="futures-contract-search" className="sr-only">Tìm thị trường</label>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5e6673]" />
              <input
                ref={searchInputRef}
                id="futures-contract-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                aria-controls="trading-pair-listbox"
                placeholder="Tìm BTCUSDT, ETHUSDT..."
                autoComplete="off"
                className="h-10 w-full bg-[#2b3139] py-2 pl-9 pr-3 text-sm text-[#eaecef] outline-none placeholder:text-[#5e6673] focus:ring-1 focus:ring-[#fcd535]"
              />
            </div>
            <div className="mt-3 flex items-center gap-5 text-xs" role="group" aria-label="Lọc tài sản định giá">
              {(["USDT", "USDC", "ALL"] as const).map((quote) => (
                <button
                  key={quote}
                  type="button"
                  aria-pressed={quoteFilter === quote}
                  onClick={() => setQuoteFilter(quote)}
                  className={`relative pb-2 font-medium ${quoteFilter === quote ? "text-[#eaecef]" : "text-[#848e9c] hover:text-[#eaecef]"}`}
                >
                  {quote === "ALL" ? "Tất cả" : quote}
                  {quoteFilter === quote && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[#fcd535]" />}
                </button>
              ))}
              <span className="ml-auto pb-2 text-[10px] text-[#5e6673]">{filteredContracts.length.toLocaleString("vi-VN")} thị trường</span>
            </div>
          </div>

          {contractsError && (
            <div role="alert" className="flex items-start justify-between gap-3 border-b border-[#2b3139] bg-[#3d3215] px-3 py-2">
              <p className="text-xs leading-5 text-[#fcd535]">{contractsError}{contracts.length > 0 && " Đang dùng danh sách dự phòng."}</p>
              <button type="button" onClick={onRetryContracts} disabled={contractsLoading} className="inline-flex h-8 flex-none items-center gap-1 px-2 text-xs font-medium text-[#fcd535] disabled:opacity-50">
                <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${contractsLoading ? "animate-spin" : ""}`} />
                Thử lại
              </button>
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto] border-b border-[#2b3139] px-4 py-2 text-[10px] text-[#5e6673]">
            <span>Cặp giao dịch</span><span>Tài sản ký quỹ</span>
          </div>
          <div id="trading-pair-listbox" role="listbox" aria-label="Danh sách thị trường" className="max-h-80 overflow-y-auto overscroll-contain">
            {renderedContracts.map((contract, index) => {
              const isSelected = contract.apiSymbol === selectedContract.apiSymbol;
              return (
                <button
                  ref={(node) => {
                    optionRefs.current[index] = node;
                  }}
                  key={contract.apiSymbol}
                  id={contractOptionId(contract.apiSymbol)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={activeOptionIndex === index ? 0 : -1}
                  onFocus={() => setActiveOptionIndex(index)}
                  onKeyDown={(event) => handleOptionKeyDown(event, index)}
                  onClick={() => selectContract(contract)}
                  className={`grid min-h-11 w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-2 text-left hover:bg-[#2b3139] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] ${isSelected ? "bg-[#2b3139]" : ""}`}
                >
                  <span><strong className="text-sm font-medium text-[#eaecef]">{contract.baseAsset}</strong><span className="text-xs text-[#848e9c]">/{contract.quoteAsset}</span></span>
                  <span className="text-xs text-[#848e9c]">{contract.marginAsset}</span>
                </button>
              );
            })}

            {!contractsLoading && filteredContracts.length === 0 && <div className="px-4 py-10 text-center text-sm text-[#848e9c]" role="status">Không tìm thấy thị trường</div>}
            {contractsLoading && contracts.length === 0 && <div role="status" className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-[#848e9c]"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Đang tải...</div>}
          </div>
          {hiddenResultCount > 0 && <p className="border-t border-[#2b3139] px-3 py-2 text-center text-[10px] text-[#5e6673]">Còn {hiddenResultCount.toLocaleString("vi-VN")} kết quả. Nhập thêm ký tự để lọc.</p>}
        </section>
      )}
    </header>
  );
}
