"use client";
import { HOLDINGS } from "@/lib/holdings";
import { pct, usd, type Ticker } from "@/lib/markets";

type Props = { tickers: Ticker[]; hidden: boolean; onToggle: () => void };

export default function Portfolio({ tickers, hidden, onToggle }: Props) {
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
    <section className="hero rounded-[24px] p-6 text-white">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm text-white/85">Net worth <span className="ml-1 rounded border border-white/40 px-1.5 py-0.5 text-xs">Demo portfolio</span></h2>
        <button onClick={onToggle} aria-pressed={hidden} className="text-xs text-white/85 hover:text-white">{hidden ? "Show" : "Hide"} balances</button>
      </div>
      <p className="num mt-2 text-3xl font-bold">{money(total)}</p>
      <p className="num mt-1 inline-block rounded-full bg-black/25 px-3 py-0.5 text-sm">{total ? `${pct(delta)} (24h)` : "Loading…"}</p>
      <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-black/25 p-0.5">
        {assets.map((a) => (
          <div key={a.symbol} title={`${a.symbol} ${total ? ((a.value / total) * 100).toFixed(1) : 0}%`}
            className="transition-[width] duration-500" style={{ width: `${total ? (a.value / total) * 100 : 0}%`, background: a.color }} />
        ))}
      </div>
      <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        {assets.map((a) => (
          <li key={a.symbol} className="flex items-center gap-2 rounded-lg bg-black/25 px-3 py-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
            <span className="font-medium">{a.symbol}</span>
            <span className="num text-xs text-white/85">{total ? `${((a.value / total) * 100).toFixed(1)}%` : ""}</span>
            <span className="num ml-auto">{money(a.value)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
