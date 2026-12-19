"use client";
import Link from "next/link";
import { useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { pct } from "@/lib/markets";
import { useDisplay } from "@/components/DisplayProvider";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { usePnl } from "@/lib/usePnl";
import { useWallets } from "@/lib/useWallets";

const tone = (n: number) => (n > 0 ? "text-up" : n < 0 ? "text-down" : "");

export default function Analytics() {
  const { tickers, error } = useMarkets();
  const { fiat, money } = useDisplay();
  const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
  const { state } = useWallets();
  const { rows, failed } = usePnl(state === "ready");
  const [note, setNote] = useState("");

  const priced = tickers.length > 0;
  const price = (s: string) => tickers.find((t) => t.symbol === s)?.price ?? 0;
  const assets = (rows ?? []).map((r) => {
    const value = r.units * price(r.symbol);
    const unrealized = priced && r.units > 0 ? value - r.cost_basis : 0;
    return { ...r, value, unrealized, total: r.realized_pnl + unrealized, roi: r.cost_basis > 0 ? (unrealized / r.cost_basis) * 100 : 0 };
  }).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const sum = (pick: (a: (typeof assets)[number]) => number) => assets.reduce((s, a) => s + pick(a), 0);
  const realized = sum((a) => a.realized_pnl);
  const unrealized = sum((a) => a.unrealized);
  const biggest = Math.max(...assets.map((a) => Math.abs(a.total)), 1e-9);

  async function exportCsv() {
    const client = supabase();
    if (!client) return;
    const [o, s] = await Promise.all([
      client.from("orders").select("closed_at, symbol, side, qty, fill_price, fee").eq("status", "filled").order("closed_at"),
      client.from("swaps").select("created_at, from_amount, to_amount, from:assets!swaps_from_asset_id_fkey(symbol), to:assets!swaps_to_asset_id_fkey(symbol)").order("created_at"),
    ]);
    if (o.error || s.error) return setNote("Export failed. Try again.");
    const orders = o.data as unknown as { closed_at: string; symbol: string; side: string; qty: number; fill_price: number; fee: number }[];
    const swaps = s.data as unknown as { created_at: string; from_amount: number; to_amount: number; from: { symbol: string }; to: { symbol: string } }[];
    const lines = [
      "time,type,pair_or_from,side_or_to,quantity_or_amount_in,price_or_amount_out,fee_in_coin",
      ...orders.map((x) => [x.closed_at, "trade", `${x.symbol}/USDT`, x.side, x.qty, x.fill_price, x.fee].join(",")),
      ...swaps.map((x) => [x.created_at, "swap", x.from.symbol, x.to.symbol, x.from_amount, x.to_amount, ""].join(",")),
    ].sort((a, b) => (a.startsWith("time") ? -1 : b.startsWith("time") ? 1 : a.localeCompare(b)));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "nexa-trade-history.csv" });
    link.click();
    URL.revokeObjectURL(url);
    setNote(`Exported ${lines.length - 1} rows.`);
  }

  return (
    <AppShell title="Analytics" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : failed ? <p className="card p-6 text-sm text-down">Could not load your PnL. Refresh the page.</p> : !rows ? <p className="card p-6 text-sm text-muted">Loading…</p> : assets.length === 0 ? (
        <section className="card p-6 text-sm">
          <h2 className="mb-1 font-bold">No trades yet</h2>
          <p className="text-muted">PnL appears after your first spot order or swap. <Link href="/wallets" className="text-accent">Get test USDT</Link>, then <Link href="/trade" className="text-accent">trade</Link> or <Link href="/swap" className="text-accent">swap</Link>.</p>
        </section>
      ) : (
        <div className="space-y-5">
          <section className="hero rounded-[24px] p-6 text-white">
            <h2 className="text-sm text-white/85">Total PnL (test money)</h2>
            <p className="num mt-2 text-3xl font-bold">{priced ? signed(realized + unrealized) : "—"}</p>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              {[["Realized", realized], ["Unrealized", unrealized], ["Fees paid", -sum((a) => a.fees_paid)]].map(([label, value]) => (
                <div key={label as string} className="rounded-lg bg-black/25 px-3 py-2">
                  <dt className="text-xs text-white/85">{label as string}</dt>
                  <dd className="num font-bold">{priced ? signed(value as number) : "—"}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-bold">PnL by coin</h2>
            <ul className="space-y-2">
              {assets.map((a) => (
                <li key={a.symbol} className="grid grid-cols-[56px_1fr_120px] items-center gap-3 text-sm">
                  <span className="font-bold">{a.symbol}</span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(Math.abs(a.total) / biggest) * 100}%`, background: a.total >= 0 ? "var(--up)" : "var(--down)" }} />
                  </div>
                  <span className={`num text-right ${tone(a.total)}`}>{priced ? signed(a.total) : "—"}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card overflow-x-auto p-5">
            <div className="mb-2 flex items-center gap-3">
              <h2 className="font-bold">Cost basis</h2>
              <output className="text-xs text-muted">{note}</output>
              <button onClick={exportCsv} className="ml-auto rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs">Export CSV</button>
            </div>
            <table className="num w-full text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="text-left">Coin</th><th className="text-right">Held</th><th className="text-right">Avg entry</th><th className="text-right">Value</th><th className="text-right">Unrealized</th><th className="text-right">ROI</th><th className="text-right">Realized</th></tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.symbol} className="border-t border-line">
                    <td className="py-2 font-bold">{a.symbol}</td>
                    <td className="text-right">{a.units.toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                    <td className="text-right">{a.units > 0 ? money(a.avg_cost) : "—"}</td>
                    <td className="text-right">{priced && a.units > 0 ? money(a.value) : "—"}</td>
                    <td className={`text-right ${tone(a.unrealized)}`}>{priced && a.units > 0 ? signed(a.unrealized) : "—"}</td>
                    <td className={`text-right ${tone(a.roi)}`}>{priced && a.units > 0 ? pct(a.roi) : "—"}</td>
                    <td className={`text-right ${tone(a.realized_pnl)}`}>{signed(a.realized_pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-muted">Weighted-average cost, valued in USDT and displayed in {fiat}. Spot orders and swaps both count; fees reduce profit.</p>
          </section>
        </div>
      )}
    </AppShell>
  );
}
