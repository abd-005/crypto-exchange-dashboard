"use client";
import { useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import OrderBook from "@/components/OrderBook";
import PriceChart from "@/components/PriceChart";
import { usd } from "@/lib/markets";
import { supabase } from "@/lib/supabase";
import { useMarketPairs } from "@/lib/useMarketPairs";
import { useMarkets } from "@/lib/useMarkets";
import { useOrders } from "@/lib/useOrders";
import { useWallets } from "@/lib/useWallets";

const TYPES = [["market", "Market"], ["limit", "Limit"], ["stop_limit", "Stop-limit"]] as const;
type OrderType = (typeof TYPES)[number][0];

export default function Trade() {
  const { tickers, error } = useMarkets();
  const pairs = useMarketPairs();
  const { state, wallets, reload: reloadWallets } = useWallets();
  const { orders, reload: reloadOrders } = useOrders(reloadWallets, state === "ready");
  const [symbol, setSymbol] = useState("BTC");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<OrderType>("market");
  const [qty, setQty] = useState("");
  const [limit, setLimit] = useState("");
  const [stop, setStop] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const symbols = pairs.map((p) => p.base);
  const activeSymbol = symbols.includes(symbol) ? symbol : (symbols[0] ?? "BTC");
  const market = tickers.find((t) => t.symbol === activeSymbol)?.price ?? 0;
  const held = (s: string) => Number(wallets.find((w) => w.symbol === s)?.available ?? 0);
  const total = Number(qty) * (type === "market" ? market : Number(limit));
  const field = "num w-full rounded-xl border border-line bg-surface-2 px-3 py-2";
  const open = orders.filter((o) => o.status === "open");
  const history = orders.filter((o) => o.status !== "open").slice(0, 10);

  async function refresh() {
    await Promise.all([reloadOrders(), reloadWallets()]);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error: failed } = await supabase()!.rpc("place_order", {
      p_symbol: activeSymbol, p_side: side, p_type: type, p_qty: qty,
      p_limit_price: type === "market" ? null : limit, p_stop_price: type === "stop_limit" ? stop : null,
    });
    setMessage(failed ? failed.message : type === "market" ? "Order filled." : "Order placed.");
    if (!failed) setQty("");
    await refresh();
    setBusy(false);
  }

  async function cancel(id: string) {
    const { error: failed } = await supabase()!.rpc("cancel_order", { p_id: id });
    setMessage(failed ? failed.message : "Order cancelled.");
    await refresh();
  }

  const row = (o: (typeof orders)[number], action?: React.ReactNode) => (
    <tr key={o.id} className="border-t border-line">
      <td className="py-2 font-bold">{o.symbol}/USDT</td>
      <td className={o.side === "buy" ? "text-up" : "text-down"}>{o.side}</td>
      <td>{o.order_type.replace("_", "-")}{o.order_type === "stop_limit" && ` @${o.stop_price}${o.triggered ? " !" : ""}`}</td>
      <td className="text-right">{o.qty}</td>
      <td className="text-right">{o.status === "filled" ? o.fill_price : (o.limit_price ?? "-")}</td>
      <td className="text-right capitalize">{o.status}</td>
      <td className="text-right">{action}</td>
    </tr>
  );
  const head = (
    <thead className="text-xs text-muted">
      <tr><th className="text-left">Pair</th><th className="text-left">Side</th><th className="text-left">Type</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">Status</th><th /></tr>
    </thead>
  );

  return (
    <AppShell title="Spot Trade" tickers={tickers} error={error}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-3">
            <select aria-label="Coin" value={activeSymbol} onChange={(e) => setSymbol(e.target.value)} className="rounded-xl border border-line bg-surface-2 px-3 py-2 font-bold">
              {symbols.map((s) => <option key={s} value={s}>{s}/USDT</option>)}
            </select>
            <span className="num text-lg font-bold">{market ? usd(market) : "-"}</span>
          </div>
          <PriceChart symbol={activeSymbol} />
          {state === "ready" && (
            <>
              <section className="card overflow-x-auto p-5">
                <h2 className="mb-2 font-bold">Open orders</h2>
                {open.length === 0 ? <p className="text-sm text-muted">No open orders.</p> : (
                  <table className="num w-full text-sm">{head}<tbody>{open.map((o) => row(o, <button onClick={() => cancel(o.id)} className="text-xs text-down">Cancel</button>))}</tbody></table>
                )}
              </section>
              <section className="card overflow-x-auto p-5">
                <h2 className="mb-2 font-bold">Order history</h2>
                {history.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
                  <table className="num w-full text-sm">{head}<tbody>{history.map((o) => row(o))}</tbody></table>
                )}
              </section>
            </>
          )}
        </div>
        <aside className="space-y-5">
          {state !== "ready" ? <AccountGate state={state} /> : (
            <form onSubmit={submit} className="card space-y-3 p-5">
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Side">
                {(["buy", "sell"] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)}
                    className={`rounded-full py-2 text-sm font-bold capitalize ${side === s ? (s === "buy" ? "bg-up text-accent-ink" : "bg-down text-white") : "bg-surface-2 text-muted"}`}>{s}</button>
                ))}
              </div>
              <select aria-label="Order type" value={type} onChange={(e) => setType(e.target.value as OrderType)} className={field}>
                {TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {type === "stop_limit" && <input aria-label="Stop price" placeholder="Stop price (USDT)" type="number" step="any" min="0" required value={stop} onChange={(e) => setStop(e.target.value)} className={field} />}
              {type !== "market" && <input aria-label="Limit price" placeholder="Limit price (USDT)" type="number" step="any" min="0" required value={limit} onChange={(e) => setLimit(e.target.value)} className={field} />}
              <input aria-label="Quantity" placeholder={`Quantity (${activeSymbol})`} type="number" step="any" min="0" required value={qty} onChange={(e) => setQty(e.target.value)} className={field} />
              <p className="num flex justify-between text-xs text-muted">
                <span>Available {side === "buy" ? `${held("USDT")} USDT` : `${held(activeSymbol)} ${activeSymbol}`}</span>
                <span>Total {total > 0 ? usd(total) : "-"}</span>
              </p>
              <button disabled={busy} className={`w-full rounded-full py-2.5 font-bold disabled:opacity-60 ${side === "buy" ? "bg-up text-accent-ink" : "bg-down text-white"}`}>
                {busy ? "Sending..." : `${side === "buy" ? "Buy" : "Sell"} ${activeSymbol}`}
              </button>
              <output className="block text-sm">{message}</output>
              <p className="text-xs text-muted">Test money. 0.1% fee. Limit and stop-limit orders fill when the live price reaches them, checked every few seconds while this page is open.</p>
            </form>
          )}
          <OrderBook symbol={activeSymbol} onPick={(price) => { if (type !== "market") setLimit(String(price)); }} />
        </aside>
      </div>
    </AppShell>
  );
}
