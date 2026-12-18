"use client";
import { pct, type Ticker } from "@/lib/markets";
import { useDisplay } from "./DisplayProvider";

// Width = 24h volume (square root, so small coins stay visible). Colour = 24h direction.
export default function MarketRibbon({ tickers, selected, onSelect }: { tickers: Ticker[]; selected: string; onSelect: (s: string) => void }) {
  const { compactMoney } = useDisplay();
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Market Ribbon</h2>
        <p className="text-xs text-muted">Width shows 24h volume, colour shows 24h change</p>
      </div>
      <div className="scroll-thin flex gap-1 overflow-x-auto pb-1">
        {tickers.length === 0 && <div className="h-16 w-full animate-pulse rounded-lg bg-surface" />}
        {tickers.map((t) => (
          <button key={t.symbol} onClick={() => onSelect(t.symbol)} aria-pressed={t.symbol === selected}
            title={`${t.name}: ${compactMoney(t.volume)} volume, ${pct(t.change)}`}
            style={{ flexGrow: Math.sqrt(t.volume), flexBasis: 0, background: `color-mix(in srgb, var(${t.change >= 0 ? "--up" : "--down"}) ${t.symbol === selected ? 34 : 14}%, transparent)` }}
            className={`h-16 min-w-16 rounded-lg border px-2 text-left ${t.symbol === selected ? "border-fg" : "border-transparent"}`}>
            <span className="block text-sm font-semibold">{t.symbol}</span>
            <span className={`num block text-xs ${t.change >= 0 ? "text-up" : "text-down"}`}>{pct(t.change)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
