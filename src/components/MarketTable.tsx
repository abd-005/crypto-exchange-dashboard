"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { pct, type Ticker } from "@/lib/markets";
import { useDisplay } from "./DisplayProvider";
import Sparkline from "@/components/Sparkline";
import { useSparklines } from "@/lib/useSparklines";
import { useFavorites } from "@/lib/useFavorites";

type Category = "all" | "gainers" | "losers" | "favorites";

const CATEGORIES: { id: Category; label: string }[] = [
  { id: "all", label: "All" },
  { id: "gainers", label: "Gainers" },
  { id: "losers", label: "Losers" },
  { id: "favorites", label: "Favorites" },
];

function changeCell(value: number | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return <span className="text-muted">—</span>;
  return <span className={value >= 0 ? "text-up" : "text-down"}>{pct(value)}</span>;
}

export default function MarketTable({
  tickers,
  onSelect,
  showCategoryChips = true,
  showDetailLink = true,
  compact = false,
}: {
  tickers: Ticker[];
  onSelect?: (s: string) => void;
  showCategoryChips?: boolean;
  showDetailLink?: boolean;
  compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const { favs, toggle: toggleFav } = useFavorites();
  const [category, setCategory] = useState<Category>("all");
  const { money, compactMoney } = useDisplay();
  const sparks = useSparklines();

  const rows = useMemo(() => {
    const q = query.toLowerCase().trim();
    return tickers.filter((t) => {
      if (q && !`${t.symbol} ${t.name}`.toLowerCase().includes(q)) return false;
      if (category === "favorites" && !favs.includes(t.symbol)) return false;
      if (category === "gainers" && !(t.change > 0)) return false;
      if (category === "losers" && !(t.change < 0)) return false;
      return true;
    });
  }, [tickers, query, category, favs]);

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 p-5">
        <h2 className="mr-auto font-semibold">Markets</h2>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search coin"
          aria-label="Search coin"
          className="w-40 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm"
        />
        <button
          onClick={() => setCategory((c) => (c === "favorites" ? "all" : "favorites"))}
          aria-pressed={category === "favorites"}
          className={`rounded-lg border border-line px-3 py-1.5 text-sm ${category === "favorites" ? "bg-accent text-accent-ink" : "bg-surface-2"}`}
        >
          ★ Favorites
        </button>
      </div>

      {showCategoryChips && (
        <div className="flex flex-wrap gap-2 px-5 pb-4">
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              onClick={() => setCategory(item.id)}
              aria-pressed={category === item.id}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                category === item.id ? "border-accent bg-accent/15 text-fg" : "border-line bg-surface-2 text-muted hover:text-fg"
              }`}
            >
              {item.label}
              {item.id === "favorites" ? ` (${favs.length})` : ""}
            </button>
          ))}
        </div>
      )}

      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr className="border-y border-line">
              <th className="px-4 py-2 text-left font-medium">Asset</th>
              <th className="px-4 py-2 text-right font-medium">Price</th>
              <th className="px-4 py-2 text-right font-medium">1h</th>
              <th className="px-4 py-2 text-right font-medium">24h</th>
              <th className="hidden px-4 py-2 text-right font-medium lg:table-cell">7d</th>
              <th className="hidden px-4 py-2 text-right font-medium md:table-cell">Market cap</th>
              <th className="hidden px-4 py-2 text-left font-medium xl:table-cell">24h trend</th>
              {!compact && <th className="hidden px-4 py-2 text-left font-medium md:table-cell">24h range</th>}
              <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Volume</th>
              {showDetailLink && <th className="px-4 py-2 text-right font-medium">Trade</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const pos = t.high > t.low ? Math.min(100, Math.max(0, ((t.price - t.low) / (t.high - t.low)) * 100)) : 50;
              const marketCap = t.marketCap;
              return (
                <tr key={t.symbol} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="whitespace-nowrap px-4 py-3">
                    <button
                      onClick={() => toggleFav(t.symbol)}
                      aria-label={`Favorite ${t.symbol}`}
                      aria-pressed={favs.includes(t.symbol)}
                      className={`mr-3 ${favs.includes(t.symbol) ? "text-accent" : "text-muted"}`}
                    >
                      ★
                    </button>
                    {onSelect ? (
                      <button onClick={() => onSelect(t.symbol)} className="font-semibold hover:text-accent">{t.symbol}</button>
                    ) : (
                      <Link href={`/markets/${t.symbol.toLowerCase()}`} className="font-semibold hover:text-accent">{t.symbol}</Link>
                    )}
                    <span className="ml-2 hidden text-muted sm:inline">{t.name}</span>
                  </td>
                  <td className="num px-4 py-3 text-right">{money(t.price)}</td>
                  <td className="num px-4 py-3 text-right">{changeCell(t.change1h)}</td>
                  <td className={`num px-4 py-3 text-right ${t.change >= 0 ? "text-up" : "text-down"}`}>{pct(t.change)}</td>
                  <td className="num hidden px-4 py-3 text-right lg:table-cell">{changeCell(t.change7d)}</td>
                  <td className="num hidden px-4 py-3 text-right text-muted md:table-cell">
                    {typeof marketCap === "number" && Number.isFinite(marketCap) ? compactMoney(marketCap) : "—"}
                  </td>
                  <td className="hidden px-4 py-2 xl:table-cell"><Sparkline values={sparks[t.symbol]} /></td>
                  {!compact && (
                    <td className="hidden px-4 py-3 md:table-cell">
                      <div className="relative h-1.5 w-32 rounded-full bg-surface-2" title={`${money(t.low)} to ${money(t.high)}`}>
                        <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${pos}%` }} />
                      </div>
                    </td>
                  )}
                  <td className="num hidden px-4 py-3 text-right text-muted sm:table-cell">{compactMoney(t.volume)}</td>
                  {showDetailLink && (
                    <td className="px-4 py-3 text-right">
                      <Link href={`/trade?symbol=${encodeURIComponent(t.symbol)}`} className="text-xs font-medium text-accent hover:underline">
                        Trade
                      </Link>
                    </td>
                  )}
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={showDetailLink ? (compact ? 9 : 10) : (compact ? 8 : 9)} className="px-4 py-8 text-center text-muted">
                  {tickers.length === 0 ? "Loading market data…" : "No coins match this filter."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
