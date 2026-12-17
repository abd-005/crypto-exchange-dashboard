"use client";
import Link from "next/link";
import type { Order } from "@/lib/useOrders";
import type { Entry } from "@/lib/useWallets";

const amount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 8 });

export default function Activity({ orders, entries, onCancel }: { orders: Order[]; entries: Entry[]; onCancel: (id: string) => void }) {
  const open = orders.filter((o) => o.status === "open").slice(0, 5);
  return (
    <section className="card p-5">
      <h2 className="mb-3 font-semibold">Open orders</h2>
      {open.length === 0 ? (
        <p className="text-sm text-muted">No open orders. <Link href="/trade" className="text-accent">Place one</Link></p>
      ) : (
        <ul className="space-y-2 text-sm">
          {open.map((o) => (
            <li key={o.id} className="num flex items-center gap-2">
              <span className={o.side === "buy" ? "text-up" : "text-down"}>{o.side}</span>
              <span>{amount(o.qty)} {o.symbol}</span>
              <span className="text-xs text-muted">@ {o.limit_price}{o.order_type === "stop_limit" && !o.triggered ? ` (stop ${o.stop_price})` : ""}</span>
              <button onClick={() => onCancel(o.id)} className="ml-auto text-xs text-down">Cancel</button>
            </li>
          ))}
        </ul>
      )}
      <h2 className="mb-3 mt-5 font-semibold">Recent activity</h2>
      {entries.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
        <ul className="space-y-2 text-sm">
          {entries.slice(0, 5).map((e) => (
            <li key={e.id} className="flex items-center gap-2">
              <span className="capitalize">{e.type}</span>
              <span className={`num ${e.amount >= 0 ? "text-up" : "text-down"}`}>{e.amount >= 0 ? "+" : ""}{amount(e.amount)} {e.symbol}</span>
              <time className="ml-auto text-xs text-muted">{new Date(e.at).toLocaleDateString()}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
