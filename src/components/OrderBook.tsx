"use client";
import { useEffect, useMemo, useState } from "react";
import { useDisplay } from "./DisplayProvider";

type Row = { price: number; qty: number };
type Trade = { price: number; qty: number; isBuyerMaker: boolean; time: number };

const GROUP_OPTIONS = [1, 10, 100, 1000] as const;

function groupRows(rows: Row[], step: number, side: "bid" | "ask") {
  const map = new Map<number, number>();
  for (const row of rows) {
    const key = side === "bid" ? Math.floor(row.price / step) * step : Math.ceil(row.price / step) * step;
    map.set(key, (map.get(key) ?? 0) + row.qty);
  }
  const grouped = [...map.entries()].map(([price, qty]) => ({ price, qty }));
  grouped.sort((a, b) => (side === "bid" ? b.price - a.price : a.price - b.price));
  return grouped;
}

function baseStep(price: number) {
  if (price >= 1000) return 1;
  if (price >= 100) return 0.1;
  if (price >= 1) return 0.01;
  if (price >= 0.1) return 0.001;
  return 0.0001;
}

export default function OrderBook({ symbol, onPick }: { symbol: string; onPick: (price: number) => void }) {
  const [book, setBook] = useState<{ symbol: string; bids: Row[]; asks: Row[] } | null>(null);
  const [bookError, setBookError] = useState(false);
  const [trades, setTrades] = useState<{ symbol: string; rows: Trade[] } | null>(null);
  const [tradesError, setTradesError] = useState(false);
  const [group, setGroup] = useState(1);
  const { money } = useDisplay();

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/markets/depth?symbol=${symbol}`);
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (active) {
          setBook({ symbol, ...data });
          setBookError(false);
        }
      } catch {
        if (active) {
          setBook((prev) => (prev?.symbol === symbol ? prev : null));
          setBookError(true);
        }
      }
    };
    load();
    const id = setInterval(load, 3000);
    return () => { active = false; clearInterval(id); };
  }, [symbol]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/markets/trades?symbol=${symbol}`);
        if (!res.ok) throw new Error();
        const data: { trades?: Trade[]; error?: string } = await res.json();
        if (active) {
          setTrades({ symbol, rows: data.trades ?? [] });
          setTradesError(Boolean(data.error));
        }
      } catch {
        if (active) {
          setTrades((prev) => (prev?.symbol === symbol ? prev : null));
          setTradesError(true);
        }
      }
    };
    load();
    const id = setInterval(load, 4000);
    return () => { active = false; clearInterval(id); };
  }, [symbol]);

  const ready = book?.symbol === symbol;
  const tradesReady = trades?.symbol === symbol;

  const step = useMemo(() => {
    const price = book?.bids[0]?.price ?? book?.asks[0]?.price ?? 0;
    return baseStep(price) * group;
  }, [book, group]);

  const groupedBids = useMemo(() => (ready ? groupRows(book.bids, step, "bid") : []), [ready, book, step]);
  const groupedAsks = useMemo(() => (ready ? groupRows(book.asks, step, "ask") : []), [ready, book, step]);

  const bestBid = ready ? book.bids[0]?.price : undefined;
  const bestAsk = ready ? book.asks[0]?.price : undefined;
  const spread = bestBid !== undefined && bestAsk !== undefined ? bestAsk - bestBid : undefined;
  const spreadPct = spread !== undefined && bestAsk ? (spread / ((bestAsk + (bestBid ?? 0)) / 2)) * 100 : undefined;
  const max = Math.max(1, ...groupedAsks.map((r) => r.qty), ...groupedBids.map((r) => r.qty));

  const side = (rows: Row[], color: string, reverse = false) => {
    const list = reverse ? [...rows].reverse() : rows;
    return list.map((r) => (
      <li key={`${color}-${r.price}`}>
        <button onClick={() => onPick(r.price)} className="num relative flex w-full justify-between px-2 py-0.5 text-xs hover:bg-surface-2">
          <span aria-hidden="true" className="absolute inset-y-0 right-0 opacity-15" style={{ width: `${(r.qty / max) * 100}%`, background: color }} />
          <span style={{ color }}>{money(r.price)}</span>
          <span className="relative text-muted">{r.qty.toFixed(4)}</span>
        </button>
      </li>
    ));
  };

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="font-bold">Order book <span className="text-xs font-normal text-muted">live market depth</span></h2>
        <label className="ml-auto flex items-center gap-2 text-xs text-muted">
          <span>Grouping</span>
          <select
            aria-label="Order book precision"
            value={group}
            onChange={(e) => setGroup(Number(e.target.value))}
            className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs text-fg"
          >
            {GROUP_OPTIONS.map((option) => (
              <option key={option} value={option}>{option}x</option>
            ))}
          </select>
        </label>
      </div>

      {!ready ? (
        <p className="text-sm text-muted">{bookError ? "Order book unavailable." : "Loading…"}</p>
      ) : (
        <ul>
          {side(groupedAsks, "var(--down)", true)}
          <li className="my-1 border-y border-line px-2 py-1.5 text-xs text-muted">
            <div className="flex items-center justify-between gap-3">
              <span>Spread</span>
              <span className="num text-fg">
                {spread !== undefined ? money(spread) : "—"}
                {spreadPct !== undefined ? <span className="ml-2 text-muted">({spreadPct.toFixed(3)}%)</span> : null}
              </span>
            </div>
          </li>
          {side(groupedBids, "var(--up)")}
        </ul>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Recent trades</h3>
          <span className="text-[11px] text-muted">last 20</span>
        </div>
        {!tradesReady ? (
          <p className="text-sm text-muted">{tradesError ? "Trades unavailable." : "Loading trades…"}</p>
        ) : trades.rows.length === 0 ? (
          <p className="text-sm text-muted">{tradesError ? "Trades unavailable." : "No recent trades."}</p>
        ) : (
          <div className="max-h-48 overflow-y-auto pr-1">
            <table className="w-full text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="pb-1 text-left font-medium">Price</th>
                  <th className="pb-1 text-right font-medium">Qty</th>
                  <th className="pb-1 text-right font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {trades.rows.map((trade) => {
                  const sideColor = trade.isBuyerMaker ? "text-down" : "text-up";
                  const time = new Date(trade.time);
                  const label = Number.isNaN(time.getTime())
                    ? "—"
                    : time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                  return (
                    <tr key={`${trade.time}-${trade.price}-${trade.qty}-${trade.isBuyerMaker}`} className="border-t border-line/60">
                      <td className={`num py-1 ${sideColor}`}>{money(trade.price)}</td>
                      <td className="num py-1 text-right text-muted">{trade.qty.toFixed(4)}</td>
                      <td className="num py-1 text-right text-muted">{label}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
