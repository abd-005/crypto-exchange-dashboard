"use client";
import { useEffect, useState } from "react";
import { compact, pct, usd, type Ticker } from "@/lib/markets";

export default function MarketTable({ tickers, onSelect }: { tickers: Ticker[]; onSelect?: (s: string) => void }) {
  const [query, setQuery] = useState("");
  const [favs, setFavs] = useState<string[]>([]);
  const [onlyFavs, setOnlyFavs] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage exists only in the browser
      setFavs(JSON.parse(localStorage.getItem("favs") ?? "[]"));
    } catch {}
  }, []);

  const toggleFav = (s: string) => {
    const next = favs.includes(s) ? favs.filter((x) => x !== s) : [...favs, s];
    setFavs(next);
    try { localStorage.setItem("favs", JSON.stringify(next)); } catch {}
  };

  const rows = tickers.filter(
    (t) => (!onlyFavs || favs.includes(t.symbol)) && `${t.symbol} ${t.name}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 p-4">
        <h2 className="mr-auto font-semibold">Markets</h2>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search coin" aria-label="Search coin"
          className="w-40 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm" />
        <button onClick={() => setOnlyFavs(!onlyFavs)} aria-pressed={onlyFavs}
          className={`rounded-lg border border-line px-3 py-1.5 text-sm ${onlyFavs ? "bg-accent text-accent-ink" : "bg-surface-2"}`}>★ Favorites</button>
      </div>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr className="border-y border-line">
              <th className="px-4 py-2 text-left font-medium">Asset</th>
              <th className="px-4 py-2 text-right font-medium">Price</th>
              <th className="px-4 py-2 text-right font-medium">24h</th>
              <th className="hidden px-4 py-2 text-left font-medium md:table-cell">24h range</th>
              <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Volume</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const pos = t.high > t.low ? Math.min(100, Math.max(0, ((t.price - t.low) / (t.high - t.low)) * 100)) : 50;
              return (
                <tr key={t.symbol} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="whitespace-nowrap px-4 py-3">
                    <button onClick={() => toggleFav(t.symbol)} aria-label={`Favorite ${t.symbol}`} aria-pressed={favs.includes(t.symbol)}
                      className={`mr-3 ${favs.includes(t.symbol) ? "text-accent" : "text-muted"}`}>★</button>
                    {onSelect ? <button onClick={() => onSelect(t.symbol)} className="font-semibold hover:text-accent">{t.symbol}</button> : <span className="font-semibold">{t.symbol}</span>}
                    <span className="ml-2 hidden text-muted sm:inline">{t.name}</span>
                  </td>
                  <td className="num px-4 py-3 text-right">{usd(t.price)}</td>
                  <td className={`num px-4 py-3 text-right ${t.change >= 0 ? "text-up" : "text-down"}`}>{pct(t.change)}</td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <div className="relative h-1.5 w-32 rounded-full bg-surface-2" title={`${usd(t.low)} to ${usd(t.high)}`}>
                      <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${pos}%` }} />
                    </div>
                  </td>
                  <td className="num hidden px-4 py-3 text-right text-muted sm:table-cell">{compact(t.volume)}</td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-muted">
                {tickers.length === 0 ? "Loading market data…" : "No coins match this filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
