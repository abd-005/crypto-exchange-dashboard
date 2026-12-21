"use client";
import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, LineSeries, createChart, type IChartApi, type ISeriesApi, type LineData, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "@/lib/markets";

const INTERVALS = ["15m", "1h", "4h", "1d"];

function sma(candles: Candle[], period: number): LineData<UTCTimestamp>[] {
  const out: LineData<UTCTimestamp>[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) out.push({ time: candles[i].time as UTCTimestamp, value: sum / period });
  }
  return out;
}

function rsi(candles: Candle[], period = 14): LineData<UTCTimestamp>[] {
  if (candles.length <= period) return [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gain += diff; else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const out: LineData<UTCTimestamp>[] = [];
  const rs = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out.push({ time: candles[period].time as UTCTimestamp, value: rs(avgGain, avgLoss) });
  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
    out.push({ time: candles[i].time as UTCTimestamp, value: rs(avgGain, avgLoss) });
  }
  return out;
}

export default function PriceChart({ symbol }: { symbol: string }) {
  const box = useRef<HTMLDivElement>(null);
  const rsiBox = useRef<HTMLDivElement>(null);
  const [interval, setIv] = useState("1h");
  const [error, setError] = useState(false);
  const [showMA, setShowMA] = useState(true);
  const [showRSI, setShowRSI] = useState(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, { autoSize: true, timeScale: { timeVisible: true } });
    const series = chart.addSeries(CandlestickSeries, { borderVisible: false });
    const ma20 = chart.addSeries(LineSeries, { color: "#f59e0b", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    const ma50 = chart.addSeries(LineSeries, { color: "#a78bfa", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });

    let rsiChart: IChartApi | null = null;
    let rsiSeries: ISeriesApi<"Line"> | null = null;
    if (showRSI && rsiBox.current) {
      rsiChart = createChart(rsiBox.current, { autoSize: true, timeScale: { timeVisible: true }, rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.1 } } });
      rsiSeries = rsiChart.addSeries(LineSeries, { color: "#38bdf8", lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false });
      rsiSeries.createPriceLine({ price: 70, color: "#64748b", lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "70" });
      rsiSeries.createPriceLine({ price: 30, color: "#64748b", lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "30" });
    }

    const paint = () => {
      const css = getComputedStyle(document.documentElement);
      const v = (n: string) => css.getPropertyValue(n).trim();
      const opts = {
        layout: { background: { color: "transparent" as const }, textColor: v("--muted") },
        grid: { vertLines: { color: v("--line") }, horzLines: { color: v("--line") } },
      };
      chart.applyOptions(opts);
      series.applyOptions({ upColor: v("--up"), downColor: v("--down"), wickUpColor: v("--up"), wickDownColor: v("--down") });
      if (rsiChart && rsiSeries) {
        rsiChart.applyOptions(opts);
        rsiSeries.applyOptions({ color: "#38bdf8" });
      }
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
        ma20.setData(showMA ? sma(data, 20) : []);
        ma50.setData(showMA ? sma(data, 50) : []);
        if (rsiSeries) rsiSeries.setData(showRSI ? rsi(data, 14) : []);
        if (first) {
          chart.timeScale().fitContent();
          rsiChart?.timeScale().fitContent();
          first = false;
        }
        setError(false);
      } catch {
        if (active) setError(true);
      }
    };
    load();
    const id = setInterval(load, 15000);

    return () => {
      active = false;
      clearInterval(id);
      window.removeEventListener("themechange", paint);
      if (rsiChart) rsiChart.remove();
      chart.remove();
    };
  }, [symbol, interval, showMA, showRSI, full]);

  const toggle = (on: boolean, set: (v: boolean) => void, label: string) => (
    <button type="button" onClick={() => set(!on)} aria-pressed={on}
      className={`rounded-md px-2.5 py-1 text-xs ${on ? "bg-surface text-fg" : "text-muted"}`}>{label}</button>
  );

  const body = (
    <section className={`card p-5 ${full ? "flex h-full min-h-0 flex-col" : ""}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">{symbol} / USDT</h2>
        <div className="flex items-center gap-1">
          {toggle(showMA, setShowMA, "MA")}
          {toggle(showRSI, setShowRSI, "RSI")}
        </div>
        <div className="flex items-center gap-1">
          {INTERVALS.map((i) => (
            <button key={i} onClick={() => setIv(i)} aria-pressed={i === interval}
              className={`num rounded-md px-2.5 py-1 text-xs ${i === interval ? "bg-surface text-fg" : "text-muted"}`}>{i}</button>
          ))}
        </div>
        <button type="button" onClick={() => setFull((v) => !v)} aria-label={full ? "Exit fullscreen" : "Fullscreen chart"} aria-pressed={full}
          className="rounded-md px-2.5 py-1 text-xs text-muted hover:bg-surface hover:text-fg">
          {full ? "Close" : "Fullscreen"}
        </button>
      </div>
      <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted">
        {showMA && <span><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: "#f59e0b" }} /> MA(20)</span>}
        {showMA && <span><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: "#a78bfa" }} /> MA(50)</span>}
        {showRSI && <span><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: "#38bdf8" }} /> RSI(14)</span>}
      </div>
      {error && <p className="mb-2 text-sm text-down">Chart data is unavailable. Retrying…</p>}
      <div ref={box} className={full ? "min-h-0 flex-1" : "h-80"} />
      {showRSI && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="mb-1 text-xs text-muted">RSI (14)</div>
          <div ref={rsiBox} className={full ? "h-40" : "h-32"} />
        </div>
      )}
    </section>
  );

  if (full) {
    return (
      <div className="fixed inset-0 z-50 bg-bg/95 p-4 backdrop-blur-sm">
        {body}
      </div>
    );
  }

  return body;
}
