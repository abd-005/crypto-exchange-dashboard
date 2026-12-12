"use client";
import Link from "next/link";
import Shell from "@/components/Shell";
import MarketTable from "@/components/MarketTable";
import { pct, usd } from "@/lib/markets";
import { useMarkets } from "@/lib/useMarkets";

export default function Home() {
  const { tickers, error } = useMarkets();
  return (
    <Shell live={tickers.length > 0 && !error}>
      <div className="scroll-thin flex gap-3 overflow-x-auto pb-2">
        {tickers.map((t) => (
          <div key={t.symbol} className="card flex shrink-0 items-center gap-3 px-4 py-2 text-sm">
            <span className="font-semibold">{t.symbol}</span>
            <span className="num">{usd(t.price)}</span>
            <span className={`num ${t.change >= 0 ? "text-up" : "text-down"}`}>{pct(t.change)}</span>
          </div>
        ))}
      </div>
      <section className="py-14 md:py-20">
        <h1 className="max-w-2xl text-4xl font-bold md:text-6xl">Your crypto markets, <span className="text-accent">in one clear view.</span></h1>
        <p className="mt-5 max-w-xl text-muted">Follow live prices, read candlestick charts and see how a portfolio is allocated.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/dashboard" className="rounded-lg bg-accent px-5 py-3 font-semibold text-accent-ink">Launch dashboard</Link>
          <Link href="/markets" className="card px-5 py-3 font-semibold">View markets</Link>
        </div>
      </section>
      <MarketTable tickers={tickers.slice(0, 5)} />
    </Shell>
  );
}
