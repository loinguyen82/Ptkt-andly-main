interface SentimentBarProps {
  bullish: number;
  bearish: number;
}

export default function SentimentBar({ bullish, bearish }: SentimentBarProps) {
  const safeBullish = Math.min(100, Math.max(0, bullish));
  const safeBearish = Math.min(100, Math.max(0, bearish));
  const total = safeBullish + safeBearish;
  const bullishWidth = total > 0 ? (safeBullish / total) * 100 : 50;

  return (
    <section className="border-b border-[#2b3139] bg-[#0b0e11] px-3 py-2 sm:px-4" aria-label="Tâm lý thị trường">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
        <span className="font-mono text-[10px] text-[#0ecb81]">Long {safeBullish}%</span>
        <div className="relative h-1 overflow-hidden bg-[#f6465d]" role="meter" aria-label={`Bên mua ${safeBullish}%, bên bán ${safeBearish}%`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bullishWidth)}>
          <div aria-hidden="true" className="h-full bg-[#0ecb81] transition-all duration-500" style={{ width: `${bullishWidth}%` }} />
        </div>
        <span className="font-mono text-[10px] text-[#f6465d]">Short {safeBearish}%</span>
      </div>
    </section>
  );
}
