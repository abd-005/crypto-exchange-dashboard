"use client";
import Link from "next/link";
import { useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { usd } from "@/lib/markets";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useWallets } from "@/lib/useWallets";

export default function Wallets() {
  const { tickers, error } = useMarkets();
  const { state, wallets, entries, reload } = useWallets();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const price = (s: string) => (s === "USDT" ? 1 : (tickers.find((t) => t.symbol === s)?.price ?? 0));
  const total = wallets.reduce((sum, w) => sum + (Number(w.available) + Number(w.locked)) * price(w.symbol), 0);

  async function claim() {
    setBusy(true);
    const { error: failed } = await supabase()!.rpc("claim_faucet");
    setMessage(failed ? failed.message : "1,000 test USDT added.");
    await reload();
    setBusy(false);
  }

  return (
    <AppShell title="Wallets" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="space-y-5">
          <section className="hero rounded-[24px] p-6 text-white">
            <h2 className="text-sm text-white/85">Spot balance (test money)</h2>
            <p className="num mt-2 text-3xl font-bold">{tickers.length ? usd(total) : "—"}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button onClick={claim} disabled={busy} className="rounded-full bg-black/30 px-4 py-2 text-sm font-bold disabled:opacity-60">
                {busy ? "Claiming…" : "Get 1,000 test USDT"}
              </button>
              <Link href="/swap" className="rounded-full bg-black/30 px-4 py-2 text-sm font-bold">Swap</Link>
              <output className="text-sm text-white/90">{message}</output>
            </div>
          </section>
          <section className="card overflow-x-auto p-5">
            <table className="num w-full text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="text-left">Coin</th><th className="text-right">Available</th><th className="text-right">Locked</th><th className="text-right">Value</th></tr>
              </thead>
              <tbody>
                {wallets.map((w) => (
                  <tr key={w.symbol} className="border-t border-line">
                    <td className="py-2 font-bold">{w.symbol}</td>
                    <td className="text-right">{Number(w.available).toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                    <td className="text-right">{Number(w.locked).toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                    <td className="text-right">{price(w.symbol) ? usd((Number(w.available) + Number(w.locked)) * price(w.symbol)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card p-5">
            <h2 className="mb-2 font-bold">Recent activity</h2>
            {entries.length === 0 && <p className="text-sm text-muted">Nothing yet. Claim test USDT to start.</p>}
            <ul className="text-sm">
              {entries.map((e) => (
                <li key={e.id} className="flex gap-3 border-t border-line py-2">
                  <span className="w-20 capitalize">{e.type}</span>
                  <span className={`num ${e.amount >= 0 ? "text-up" : "text-down"}`}>{e.amount >= 0 ? "+" : ""}{e.amount.toLocaleString("en-US", { maximumFractionDigits: 8 })} {e.symbol}</span>
                  <time className="ml-auto text-xs text-muted">{new Date(e.at).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </AppShell>
  );
}
