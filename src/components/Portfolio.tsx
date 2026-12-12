"use client";
import { useState } from "react";
import { pct, usd, type Ticker } from "@/lib/markets";

// Sample holdings until accounts and the Supabase ledger are built.
const HOLDINGS = [
  { symbol: "BTC", qty: 0.25, color: "#10B981" },
  { symbol: "ETH", qty: 3.2, color: "#3B82F6" },
  { symbol: "SOL", qty: 40, color: "#8B5CF6" },
  { symbol: "BNB", qty: 6, color: "#F59E0B" },
];

export default function Portfolio({ tickers }: { tickers: Ticker[] }) {
  const [hidden, setHidden] = useState(false);
  const assets = HOLDINGS.map((h) => {
    const t = tickers.find((x) => x.symbol === h.symbol);
    const value = t ? t.price * h.qty : 0;
    return { ...h, value, previous: t ? value / (1 + t.change / 100) : 0, change: t?.change ?? 0 };
  });
  const total = assets.reduce((s, a) => s + a.value, 0);
  const previous = assets.reduce((s, a) => s + a.previous, 0);
  const delta = previous ? ((total - previous) / previous) * 100 : 0;
  const money = (n: number) => (!total ? "—" : hidden ? "••••••" : usd(n));

  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm text-muted">Net worth <span className="ml-1 rounded border border-line px-1.5 py-0.5 text-xs">Demo portfolio</span></h2>
        <button onClick={() => setHidden(!hidden)} aria-pressed={hidden} className="text-xs text-muted hover:text-fg">{hidden ? "Show" : "Hide"} balances</button>
      </div>
      <p className="num mt-2 text-3xl font-bold">{money(total)}</p>
      <p className={`num text-sm ${delta >= 0 ? "text-up" : "text-down"}`}>{total ? `${pct(delta)} (24h)` : " "}</p>
      <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-surface-2">
        {assets.map((a) => (
          <div key={a.symbol} title={`${a.symbol} ${total ? ((a.value / total) * 100).toFixed(1) : 0}%`}
            className="transition-[width] duration-500" style={{ width: `${total ? (a.value / total) * 100 : 0}%`, background: a.color }} />
        ))}
      </div>
      <ul className="mt-4 space-y-3 text-sm">
        {assets.map((a) => (
          <li key={a.symbol} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
            <span className="font-medium">{a.symbol}</span>
            <span className="num text-xs text-muted">{total ? `${((a.value / total) * 100).toFixed(1)}%` : ""}</span>
            <span className="num ml-auto">{money(a.value)}</span>
            <span className={`num w-16 text-right text-xs ${a.change >= 0 ? "text-up" : "text-down"}`}>{total ? pct(a.change) : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
