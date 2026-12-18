"use client";
import { useEffect, useState } from "react";
import { points } from "@/components/Sparkline";
import type { Holding } from "@/lib/holdings";
import { pct, type Candle } from "@/lib/markets";
import { useDisplay } from "./DisplayProvider";

const RANGES = [7, 30, 90];
type Day = { time: number; value: number };

const date = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default function Performance({ hidden, holdings }: { hidden: boolean; holdings: Holding[] }) {
  const [range, setRange] = useState(30);
  const [history, setHistory] = useState<Day[]>([]);
  const [failed, setFailed] = useState(false);
  const { money: formatMoney } = useDisplay();

  // A string key, so the chart reloads only when the holdings really change.
  const key = holdings.map((h) => `${h.symbol}:${h.qty}`).join(",");
  const hasCoins = holdings.some((h) => h.symbol !== "USDT");

  useEffect(() => {
    const held = key ? key.split(",").map((part) => { const [symbol, qty] = part.split(":"); return { symbol, qty: Number(qty) }; }) : [];
    const cash = held.find((h) => h.symbol === "USDT")?.qty ?? 0;
    const coinsHeld = held.filter((h) => h.symbol !== "USDT");
    if (!coinsHeld.length) return;
    let alive = true;
    Promise.all(
      coinsHeld.map(async (h) => {
        const res = await fetch(`/api/markets/klines?symbol=${h.symbol}&interval=1d`);
        if (!res.ok) throw new Error("unavailable");
        const candles: Candle[] = await res.json();
        return new Map(candles.map((c) => [c.time, c.close * h.qty]));
      }),
    )
      .then((coins) => {
        // Only keep days that every coin has, so the total is never partial.
        const days = [...coins[0].keys()].filter((t) => coins.every((c) => c.has(t))).sort((a, b) => a - b);
        if (alive) setHistory(days.map((time) => ({ time, value: cash + coins.reduce((s, c) => s + c.get(time)!, 0) })));
      })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [key]);

  const days = history.slice(-(range + 1));
  const values = days.map((d) => d.value);
  const ready = hasCoins && days.length > 1;
  const change = ready ? ((values[values.length - 1] - values[0]) / values[0]) * 100 : 0;
  const money = (n: number) => (hidden ? "••••••" : formatMoney(n));
  const line = ready ? points(values, 600, 160) : "";

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Performance</h2>
        {ready && <span className={`num text-sm ${change >= 0 ? "text-up" : "text-down"}`}>{pct(change)}</span>}
        <div className="ml-auto flex gap-1" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r} onClick={() => setRange(r)} aria-pressed={range === r}
              className={`rounded-lg border border-line px-3 py-1 text-xs ${range === r ? "bg-accent text-accent-ink" : "bg-surface-2"}`}>{r}D</button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted">What your current holdings were worth on past days</p>

      {ready ? (
        <>
          <div className="num mt-3 flex justify-between text-xs text-muted">
            <span>High {money(Math.max(...values))}</span>
            <span>Low {money(Math.min(...values))}</span>
          </div>
          <svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" aria-label={`Portfolio value over ${range} days: ${pct(change)}`}
            className={`mt-2 h-40 w-full ${change >= 0 ? "text-up" : "text-down"}`}>
            <polygon points={`0,160 ${line} 600,160`} fill="currentColor" opacity="0.1" />
            <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="num mt-2 flex justify-between text-xs text-muted">
            <span>{date(days[0].time)}</span>
            <span>{date(days[days.length - 1].time)}</span>
          </div>
        </>
      ) : (
        <p className="grid h-40 place-items-center text-sm text-muted">{!hasCoins ? "Buy a coin to see how your portfolio performs." : failed ? "History is unavailable right now." : "Loading history…"}</p>
      )}
    </section>
  );
}
