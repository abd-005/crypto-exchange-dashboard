"use client";
import { useEffect, useState } from "react";
import { useDisplay } from "./DisplayProvider";

type Row = { price: number; qty: number };

export default function OrderBook({ symbol, onPick }: { symbol: string; onPick: (price: number) => void }) {
  const [book, setBook] = useState<{ symbol: string; bids: Row[]; asks: Row[] } | null>(null);
  const { money } = useDisplay();

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/markets/depth?symbol=${symbol}`);
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (active) setBook({ symbol, ...data });
      } catch {
        if (active) setBook(null);
      }
    };
    load();
    const id = setInterval(load, 3000);
    return () => { active = false; clearInterval(id); };
  }, [symbol]);

  const ready = book?.symbol === symbol;
  const max = ready ? Math.max(...book.asks.map((r) => r.qty), ...book.bids.map((r) => r.qty)) : 1;
  const side = (rows: Row[], color: string) => rows.map((r) => (
    <li key={r.price}>
      <button onClick={() => onPick(r.price)} className="num relative flex w-full justify-between px-2 py-0.5 text-xs hover:bg-surface-2">
        <span aria-hidden="true" className="absolute inset-y-0 right-0 opacity-15" style={{ width: `${(r.qty / max) * 100}%`, background: color }} />
        <span style={{ color }}>{money(r.price)}</span><span className="relative">{r.qty}</span>
      </button>
    </li>
  ));

  return (
    <section className="card p-4">
      <h2 className="mb-2 font-bold">Order book <span className="text-xs font-normal text-muted">live market depth</span></h2>
      {!ready ? <p className="text-sm text-muted">Loading…</p> : (
        <ul>
          {side([...book.asks].reverse(), "var(--down)")}
          <li className="my-1 border-t border-line" />
          {side(book.bids, "var(--up)")}
        </ul>
      )}
    </section>
  );
}
