"use client";
import { useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useWallets } from "@/lib/useWallets";

export default function Swap() {
  const { tickers, error } = useMarkets();
  const { state, wallets, reload } = useWallets();
  const [from, setFrom] = useState("USDT");
  const [to, setTo] = useState("BTC");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const price = (s: string) => (s === "USDT" ? 1 : (tickers.find((t) => t.symbol === s)?.price ?? 0));
  const available = wallets.find((w) => w.symbol === from)?.available ?? "0";
  const estimate = price(to) ? (Number(amount) * price(from) * 0.999) / price(to) : 0;
  const field = "rounded-xl border border-line bg-surface-2 px-3 py-2";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { data, error: failed } = await supabase()!.rpc("swap_assets", { p_from: from, p_to: to, p_amount: amount });
    setMessage(failed ? failed.message : `You received ${data} ${to}.`);
    if (!failed) setAmount("");
    await reload();
    setBusy(false);
  }

  const picker = (label: string, value: string, set: (s: string) => void) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value)} className={field}>
      {wallets.map((w) => <option key={w.symbol}>{w.symbol}</option>)}
    </select>
  );

  return (
    <AppShell title="Swap" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <form onSubmit={submit} className="card mx-auto max-w-md space-y-5 p-6">
          <div>
            <p className="mb-2 flex justify-between text-xs text-muted">
              <span>You pay</span>
              <button type="button" onClick={() => setAmount(available)} className="num text-accent">Max {Number(available)}</button>
            </p>
            <div className="flex gap-2">
              <input aria-label="Amount" type="number" step="any" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={`num min-w-0 flex-1 ${field}`} />
              {picker("From coin", from, setFrom)}
            </div>
          </div>
          <button type="button" onClick={() => { setFrom(to); setTo(from); setAmount(""); }} className="mx-auto block text-sm text-accent">⇅ Flip</button>
          <div>
            <p className="mb-2 text-xs text-muted">You get (estimate, 0.1% fee)</p>
            <div className="flex gap-2">
              <output className={`num min-w-0 flex-1 overflow-hidden ${field}`}>{estimate ? estimate.toFixed(8) : "0.00"}</output>
              {picker("To coin", to, setTo)}
            </div>
          </div>
          <button disabled={busy || from === to} className="w-full rounded-full bg-accent py-2.5 font-bold text-accent-ink disabled:opacity-60">
            {busy ? "Swapping…" : "Swap"}
          </button>
          <output className="block text-sm">{message}</output>
        </form>
      )}
    </AppShell>
  );
}
