"use client";
import { useMemo, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import OrderBook from "@/components/OrderBook";
import PriceChart from "@/components/PriceChart";
import { useDisplay } from "@/components/DisplayProvider";
import { supabase } from "@/lib/supabase";
import { useMarketPairs } from "@/lib/useMarketPairs";
import { useMarkets } from "@/lib/useMarkets";
import { useOrders, type Order } from "@/lib/useOrders";
import { useWallets } from "@/lib/useWallets";
import { newIdempotencyKey } from "@/lib/idempotency";

const TYPES = [["market", "Market"], ["limit", "Limit"], ["stop_limit", "Stop-limit"]] as const;
type OrderType = (typeof TYPES)[number][0];
const PCTS = [25, 50, 75, 100] as const;

type Props = { initialSymbol?: string };

function tempId() {
  const id = globalThis.crypto?.randomUUID?.();
  return `temp-${id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`;
}

export default function Trade({ initialSymbol }: Props) {
  const { tickers, error } = useMarkets();
  const pairs = useMarketPairs();
  const { money } = useDisplay();
  const { state, wallets, reload: reloadWallets } = useWallets();
  const { orders, reload: reloadOrders } = useOrders(reloadWallets, state === "ready");
  const [symbol, setSymbol] = useState((initialSymbol ?? "BTC").toUpperCase());
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<OrderType>("market");
  const [qty, setQty] = useState("");
  const [limit, setLimit] = useState("");
  const [stop, setStop] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelAllBusy, setCancelAllBusy] = useState(false);
  const [sizePct, setSizePct] = useState(0);
  const [optimistic, setOptimistic] = useState<Order[]>([]);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());

  const symbols = useMemo(() => pairs.map((p) => p.base), [pairs]);
  const activeSymbol = symbols.includes(symbol) ? symbol : (symbols[0] ?? "BTC");
  const market = tickers.find((t) => t.symbol === activeSymbol)?.price ?? 0;
  const held = (s: string) => Number(wallets.find((w) => w.symbol === s)?.available ?? 0);
  const execPrice = type === "market" ? market : Number(limit);
  const total = Number(qty) * execPrice;
  const field = "num w-full rounded-xl border border-line bg-surface-2 px-3 py-2";
  const mergedOrders = useMemo(() => {
    const hidden = hiddenIds;
    const base = orders.filter((o) => !hidden.has(o.id));
    const ids = new Set(base.map((o) => o.id));
    const extras = optimistic.filter((o) => !ids.has(o.id) && !hidden.has(o.id));
    return [...extras, ...base].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  }, [orders, optimistic, hiddenIds]);
  const open = mergedOrders.filter((o) => o.status === "open");
  const history = mergedOrders.filter((o) => o.status !== "open").slice(0, 10);

  async function refresh() {
    await Promise.all([reloadOrders(), reloadWallets()]);
  }

  function applyPct(pct: number) {
    setSizePct(pct);
    if (side === "sell") {
      const avail = held(activeSymbol);
      setQty(avail > 0 ? String(Number(((avail * pct) / 100).toFixed(8))) : "");
      return;
    }
    const avail = held("USDT");
    const price = execPrice;
    if (avail > 0 && price > 0) {
      setQty(String(Number((((avail * pct) / 100) / price).toFixed(8))));
    } else {
      setQty("");
    }
  }

  function syncQtyFromSlider(next: number) {
    applyPct(next);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const q = Number(qty);
    if (!q || q <= 0) { setMessage("Enter a valid amount."); return; }
    if (type !== "market" && (!Number(limit) || Number(limit) <= 0)) { setMessage("Enter a valid limit price."); return; }
    if (type === "stop_limit" && (!Number(stop) || Number(stop) <= 0)) { setMessage("Enter a valid stop price."); return; }
    setBusy(true);
    setMessage("");
    const id = tempId();
    const temp: Order = {
      id,
      symbol: activeSymbol,
      side,
      order_type: type,
      qty: q,
      limit_price: type === "market" ? null : Number(limit),
      stop_price: type === "stop_limit" ? Number(stop) : null,
      triggered: false,
      status: type === "market" ? "filled" : "open",
      fill_price: type === "market" ? market : null,
      created_at: new Date().toISOString(),
    };
    setOptimistic((prev) => [temp, ...prev]);
    setQty("");
    const { error: failed } = await supabase()!.rpc("place_order", {
      p_symbol: activeSymbol,
      p_side: side,
      p_type: type,
      p_qty: String(q),
      p_limit_price: type === "market" ? null : limit,
      p_stop_price: type === "stop_limit" ? stop : null,
      p_idem: newIdempotencyKey(),
    });
    if (failed) {
      setOptimistic((prev) => prev.filter((o) => o.id !== id));
      setQty(String(q));
      setMessage(failed.message);
    } else {
      setMessage(type === "market" ? "Order filled." : "Order placed.");
      setOptimistic((prev) => prev.filter((o) => o.id !== id));
    }
    await refresh();
    setBusy(false);
  }

  async function cancel(id: string) {
    if (id.startsWith("temp-")) return;
    setMessage("");
    setHiddenIds((prev) => new Set(prev).add(id));
    const { error: failed } = await supabase()!.rpc("cancel_order", { p_id: id, p_idem: newIdempotencyKey() });
    if (failed) {
      setHiddenIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setMessage(failed.message);
    } else {
      setMessage("Order cancelled.");
    }
    await refresh();
  }

  async function cancelAll() {
    const targets = open.filter((o) => !o.id.startsWith("temp-"));
    if (targets.length === 0) return;
    if (!window.confirm(`Cancel all ${targets.length} open order${targets.length === 1 ? "" : "s"}?`)) return;
    setCancelAllBusy(true);
    setMessage("");
    setHiddenIds((prev) => {
      const next = new Set(prev);
      for (const o of targets) next.add(o.id);
      return next;
    });
    const results = await Promise.allSettled(targets.map((o) => supabase()!.rpc("cancel_order", { p_id: o.id, p_idem: newIdempotencyKey() })));
    const failedIds: string[] = [];
    const errors: string[] = [];
    results.forEach((r, i) => {
      const err = r.status === "fulfilled" ? r.value.error : r.reason;
      if (err) {
        failedIds.push(targets[i].id);
        errors.push(typeof err === "object" && err && "message" in err ? String((err as { message: string }).message) : "Cancel failed");
      }
    });
    if (failedIds.length > 0) {
      setHiddenIds((prev) => {
        const next = new Set(prev);
        for (const oid of failedIds) next.delete(oid);
        return next;
      });
      setMessage(`Some orders could not be cancelled: ${errors[0]}`);
    } else {
      setMessage(`Cancelled ${targets.length} order${targets.length === 1 ? "" : "s"}.`);
    }
    await refresh();
    setCancelAllBusy(false);
  }

  const row = (o: Order, action?: React.ReactNode) => (
    <tr key={o.id} className="border-t border-line">
      <td className="py-2 font-bold">{o.symbol}/USDT</td>
      <td className={o.side === "buy" ? "text-up" : "text-down"}>{o.side}</td>
      <td>{o.order_type.replace("_", "-")}{o.order_type === "stop_limit" && ` @${o.stop_price}${o.triggered ? " !" : ""}`}</td>
      <td className="text-right">{o.qty}</td>
      <td className="text-right">{o.status === "filled" ? (o.fill_price ?? "-") : (o.limit_price ?? "-")}</td>
      <td className="text-right capitalize">{o.status}</td>
      <td className="text-right">{action}</td>
    </tr>
  );
  const head = (
    <thead className="text-xs text-muted">
      <tr><th className="text-left">Pair</th><th className="text-left">Side</th><th className="text-left">Type</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">Status</th><th /></tr>
    </thead>
  );

  const priceHint = type === "market" ? market : Number(limit);

  return (
    <AppShell title="Spot Trade" tickers={tickers} error={error}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-3">
            <select aria-label="Coin" value={activeSymbol} onChange={(e) => { setSymbol(e.target.value); setSizePct(0); }} className="rounded-xl border border-line bg-surface-2 px-3 py-2 font-bold">
              {symbols.map((s) => <option key={s} value={s}>{s}/USDT</option>)}
            </select>
            <span className="num text-lg font-bold">{market ? money(market) : "-"}</span>
          </div>
          <PriceChart symbol={activeSymbol} />
          {state === "ready" && (
            <>
              <section className="card overflow-x-auto p-5">
                <div className="mb-2 flex items-center gap-3">
                  <h2 className="font-bold">Open orders</h2>
                  {open.length > 0 && (
                    <button type="button" onClick={cancelAll} disabled={cancelAllBusy} className="ml-auto rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-down hover:bg-down/10 disabled:opacity-60">
                      {cancelAllBusy ? "Cancelling..." : "Cancel all"}
                    </button>
                  )}
                </div>
                {open.length === 0 ? <p className="text-sm text-muted">No open orders.</p> : (
                  <table className="num w-full text-sm">{head}<tbody>{open.map((o) => row(o, o.id.startsWith("temp-") ? <span className="text-xs text-muted">Pending</span> : <button onClick={() => cancel(o.id)} className="text-xs text-down">Cancel</button>))}</tbody></table>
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

        <div className="space-y-5">
          <section className="card p-5">
            <div className="grid grid-cols-2 gap-2">
              {(["buy", "sell"] as const).map((s) => (
                <button key={s} onClick={() => { setSide(s); setSizePct(0); }} className={`rounded-xl py-2 text-sm font-bold ${side === s ? (s === "buy" ? "bg-up text-white" : "bg-down text-white") : "bg-surface-2 text-muted"}`}>{s === "buy" ? "Buy" : "Sell"}</button>
              ))}
            </div>
            {state !== "ready" ? <div className="mt-4"><AccountGate state={state} /></div> : (
              <form onSubmit={submit} className="mt-4 space-y-3 text-sm">
                <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
                  {TYPES.map(([v, label]) => <button key={v} type="button" onClick={() => { setType(v); setSizePct(0); }} className={`flex-1 rounded-lg py-1.5 ${type === v ? "bg-surface text-fg shadow" : "text-muted"}`}>{label}</button>)}
                </div>
                {type === "stop_limit" && <label className="block">Stop (USDT)<input required value={stop} onChange={(e) => setStop(e.target.value)} type="number" min="0" step="any" className={field} /></label>}
                {type !== "market" && <label className="block">{type === "stop_limit" ? "Limit (USDT)" : "Price (USDT)"}<input required value={limit} onChange={(e) => { setLimit(e.target.value); setSizePct(0); }} type="number" min="0" step="any" className={field} /></label>}
                <label className="block">Amount ({activeSymbol})<input required value={qty} onChange={(e) => { setQty(e.target.value); setSizePct(0); }} type="number" min="0" step="any" className={field} /></label>
                <div className="space-y-2">
                  <div className="flex gap-1.5">
                    {PCTS.map((p) => (
                      <button key={p} type="button" onClick={() => applyPct(p)}
                        className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold ${sizePct === p ? "border-current text-fg" : "border-line text-muted hover:text-fg"}`}>
                        {p}%
                      </button>
                    ))}
                  </div>
                  <label className="block text-xs text-muted">
                    <div className="mb-1 flex justify-between"><span>Size</span><span className="num">{sizePct}%</span></div>
                    <input type="range" min={0} max={100} step={1} value={sizePct} onChange={(e) => syncQtyFromSlider(Number(e.target.value))} className="w-full accent-current" />
                  </label>
                  {side === "buy" && type !== "market" && !priceHint && <p className="text-xs text-muted">Enter a limit price to size buys by %.</p>}
                </div>
                <div className="num space-y-1 text-xs text-muted">
                  <p className="flex justify-between"><span>Available</span><span>{side === "buy" ? `${held("USDT").toFixed(2)} USDT` : `${held(activeSymbol)} ${activeSymbol}`}</span></p>
                  {type !== "market" && <p className="flex justify-between"><span>Total</span><span>{total ? money(total) : "-"}</span></p>}
                </div>
                <button disabled={busy} className={`w-full rounded-full py-3 font-bold disabled:opacity-60 ${side === "buy" ? "bg-up text-white" : "bg-down text-white"}`}>
                  {busy ? "Placing..." : `${side === "buy" ? "Buy" : "Sell"} ${activeSymbol}`}
                </button>
                {message && <p role="status" className="text-muted">{message}</p>}
              </form>
            )}
          </section>
          <OrderBook symbol={activeSymbol} onPick={(p) => { setLimit(String(p)); setSizePct(0); }} />
        </div>
      </div>
    </AppShell>
  );
}
