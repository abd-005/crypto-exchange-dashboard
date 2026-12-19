"use client";
import { useState } from "react";
import { pct, type Ticker } from "@/lib/markets";
import { useDisplay } from "./DisplayProvider";
import { useFavorites } from "@/lib/useFavorites";

const TABS = ["Gainers", "Losers", "Favorites"] as const;

export default function Watchlist({ tickers, onSelect }: { tickers: Ticker[]; onSelect: (s: string) => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Gainers");
  const { favs } = useFavorites();
  const { money } = useDisplay();
  const rows =
    tab === "Gainers" ? tickers.filter((t) => t.change > 0).sort((a, b) => b.change - a.change)
    : tab === "Losers" ? tickers.filter((t) => t.change < 0).sort((a, b) => a.change - b.change)
    : tickers.filter((t) => favs.includes(t.symbol));

  return (
    <section className="card p-5">
      <h2 className="mb-3 font-semibold">Market pulse</h2>
      <div className="flex gap-1 rounded-full bg-surface p-1">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-pressed={t === tab}
            className={`flex-1 rounded-full py-1 text-xs font-medium ${t === tab ? "bg-accent text-accent-ink" : "text-muted"}`}>{t}</button>
        ))}
      </div>
      <ul className="mt-3 space-y-2">
        {rows.slice(0, 5).map((t) => (
          <li key={t.symbol}>
            <button onClick={() => onSelect(t.symbol)} className="pod text-sm">
              <span className="pod-body">
                <span className="font-semibold">{t.symbol}</span>
                <span className="num ml-auto">{money(t.price)}</span>
                <span className={`num text-xs ${t.change >= 0 ? "text-up" : "text-down"}`}>{pct(t.change)}</span>
              </span>
              <span className="pod-btn" aria-hidden="true">↗</span>
            </button>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-2 py-3 text-sm text-muted">
            {!tickers.length ? "Loading…" : tab === "Favorites" ? "Star a coin in the Markets table." : `No ${tab.toLowerCase()} right now.`}
          </li>
        )}
      </ul>
    </section>
  );
}
