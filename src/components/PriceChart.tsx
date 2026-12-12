"use client";
import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, createChart, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "@/lib/markets";

const INTERVALS = ["15m", "1h", "4h", "1d"];

export default function PriceChart({ symbol }: { symbol: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [interval, setIv] = useState("1h");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, { autoSize: true, timeScale: { timeVisible: true } });
    const series = chart.addSeries(CandlestickSeries, { borderVisible: false });

    const paint = () => {
      const css = getComputedStyle(document.documentElement);
      const v = (n: string) => css.getPropertyValue(n).trim();
      chart.applyOptions({
        layout: { background: { color: "transparent" }, textColor: v("--muted") },
        grid: { vertLines: { color: v("--line") }, horzLines: { color: v("--line") } },
      });
      series.applyOptions({ upColor: v("--up"), downColor: v("--down"), wickUpColor: v("--up"), wickDownColor: v("--down") });
    };
    paint();
    window.addEventListener("themechange", paint);

    let active = true;
    let first = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/markets/klines?symbol=${symbol}&interval=${interval}`);
        if (!res.ok) throw new Error();
        const data: Candle[] = await res.json();
        if (!active) return;
        series.setData(data.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
        if (first) { chart.timeScale().fitContent(); first = false; }
        setError(false);
      } catch {
        if (active) setError(true);
      }
    };
    load();
    const id = setInterval(load, 15000);

    return () => { active = false; clearInterval(id); window.removeEventListener("themechange", paint); chart.remove(); };
  }, [symbol, interval]);

  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center gap-1">
        <h2 className="mr-auto font-semibold">{symbol} / USDT</h2>
        {INTERVALS.map((i) => (
          <button key={i} onClick={() => setIv(i)} aria-pressed={i === interval}
            className={`num rounded-md px-2.5 py-1 text-xs ${i === interval ? "bg-surface-2 text-fg" : "text-muted"}`}>{i}</button>
        ))}
      </div>
      {error && <p className="mb-2 text-sm text-down">Chart data is unavailable. Retrying…</p>}
      <div ref={box} className="h-80" />
    </section>
  );
}
