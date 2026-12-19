"use client";
import { useEffect, useState } from "react";
import { FIAT_RATES, pct, type Candle, type Fiat, type Ticker } from "@/lib/markets";
import { useDisplay } from "../DisplayProvider";

const FIAT_SIGNS: Record<Fiat, string> = { USD: "$", EUR: "€", GBP: "£", BDT: "৳" };

// Live price, 48h line and a "what would my money buy" calculator. No account needed.
export default function CoinSpotlight({ ticker }: { ticker?: Ticker }) {
  const [amount, setAmount] = useState("100");
  const [line, setLine] = useState<{ symbol: string; points: string } | null>(null);
  const { fiat, money } = useDisplay();
  const coinSymbol = ticker?.symbol;

  useEffect(() => {
    if (!coinSymbol) return;
    let active = true;
    fetch(`/api/markets/klines?symbol=${coinSymbol}&interval=1h`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: Candle[]) => {
        const closes = data.slice(-48).map((c) => c.close);
        const min = Math.min(...closes), span = Math.max(...closes) - min || 1;
        const points = closes.map((c, i) => `${(i / (closes.length - 1)) * 300},${76 - ((c - min) / span) * 72}`).join(" ");
        if (active) setLine({ symbol: coinSymbol, points });
      })
      .catch(() => { if (active) setLine(null); });
    return () => { active = false; };
  }, [coinSymbol]);

  const value = Number(amount) / FIAT_RATES[fiat];
  return (
    <div className="card p-6">
      {!ticker ? <p className="py-24 text-center text-sm text-muted">Loading live price…</p> : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-semibold">{ticker.name} <span className="text-muted">{ticker.symbol}</span></p>
            <p className={`num text-sm ${ticker.change >= 0 ? "text-up" : "text-down"}`}>{pct(ticker.change)}</p>
          </div>
          <p className="num mt-1 text-3xl font-bold">{money(ticker.price)}</p>
          <svg viewBox="0 0 300 80" className="mt-4 h-20 w-full" preserveAspectRatio="none" role="img" aria-label={`${ticker.symbol} price over the last 48 hours`}>
            {line?.symbol === ticker.symbol && <polyline points={line.points} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          </svg>
          <label className="mt-4 flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm">
            <span className="whitespace-nowrap text-muted">If I put in {FIAT_SIGNS[fiat]}</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
              aria-label={`Amount in ${fiat}`} className="num w-full min-w-0 bg-transparent font-bold outline-none" />
          </label>
          <p className="mt-3 text-sm text-muted">You would get about <span className="num font-bold text-fg">{value > 0 ? (value / ticker.price).toFixed(6) : "0"} {ticker.symbol}</span>, before fees.</p>
        </>
      )}
    </div>
  );
}
