"use client";
import { useEffect, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useWallets } from "@/lib/useWallets";
import { newIdempotencyKey } from "@/lib/idempotency";

const QUOTE_SECONDS = 15;
const SLIPPAGE_OPTIONS = [0.1, 0.5, 1.0] as const;

type SwapStatus = "idle" | "submitting" | "success" | "error";

export default function Swap() {
  const { tickers, error } = useMarkets();
  const { state, wallets, reload } = useWallets();
  const [from, setFrom] = useState("USDT");
  const [to, setTo] = useState("BTC");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<SwapStatus>("idle");
  const [slippage, setSlippage] = useState<number>(0.5);
  const [quoteLeft, setQuoteLeft] = useState(QUOTE_SECONDS);

  const price = (s: string) => (s === "USDT" ? 1 : (tickers.find((t) => t.symbol === s)?.price ?? 0));
  const available = wallets.find((w) => w.symbol === from)?.available ?? "0";
  const fromPrice = price(from);
  const toPrice = price(to);
  const hasQuote = fromPrice > 0 && toPrice > 0 && Number(amount) > 0;
  const rate = toPrice ? fromPrice / toPrice : 0;
  const grossEstimate = hasQuote ? (Number(amount) * fromPrice) / toPrice : 0;
  const estimate = grossEstimate * 0.999;
  const minimumReceived = estimate * (1 - slippage / 100);
  const quoteExpired = quoteLeft <= 0;
  const busy = status === "submitting";
  const field = "rounded-xl border border-line bg-surface-2 px-3 py-2";

  useEffect(() => {
    const id = window.setInterval(() => {
      setQuoteLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  function resetQuote() {
    setQuoteLeft(QUOTE_SECONDS);
  }

  function refreshQuote() {
    resetQuote();
    setStatus((s) => (s === "error" ? "idle" : s));
    if (status === "error") setMessage("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (quoteExpired || from === to || !Number(amount)) return;
    const snapshotAmount = amount;
    const snapshotMessage = message;
    setStatus("submitting");
    setMessage(`Submitting swap… you should receive at least ${minimumReceived.toFixed(8)} ${to}.`);
    setAmount(""); // optimistic: clear input immediately

    const { data, error: failed } = await supabase()!.rpc("swap_assets", { p_from: from, p_to: to, p_amount: snapshotAmount, p_idem: newIdempotencyKey() });

    if (failed) {
      // rollback optimistic UI
      setAmount(snapshotAmount);
      setMessage((snapshotMessage ? `${snapshotMessage} ` : "") + `Swap failed: ${failed.message}`);
      setStatus("error");
      return;
    }

    setMessage(`Swap complete. You received ${data} ${to}.`);
    setStatus("success");
    await reload();
  }

  const picker = (label: string, value: string, set: (s: string) => void) => (
    <select aria-label={label} value={value} onChange={(e) => { set(e.target.value); setStatus("idle"); resetQuote(); }} className={field}>
      {wallets.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
    </select>
  );

  const quoteTone = quoteExpired ? "text-down" : quoteLeft <= 5 ? "text-amber-300" : "text-muted";

  return (
    <AppShell title="Swap" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <form onSubmit={submit} className="card mx-auto max-w-md space-y-5 p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold">Convert assets</p>
              <p className="text-xs text-muted">Live quote refreshes every 15 seconds.</p>
            </div>
            <div className="text-right">
              <p className={`num text-sm font-bold ${quoteTone}`} aria-live="polite">
                {quoteExpired ? "Quote expired" : `Quote ${quoteLeft}s`}
              </p>
              <button type="button" onClick={refreshQuote} className="text-xs text-accent hover:underline">
                Refresh quote
              </button>
            </div>
          </div>

          {error && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">Market prices are temporarily unavailable. Quotes may be incomplete.</p>}

          <div>
            <p className="mb-2 flex justify-between text-xs text-muted">
              <span>You pay</span>
              <button type="button" onClick={() => { setAmount(available); setStatus("idle"); resetQuote(); }} className="num text-accent">Max {Number(available)}</button>
            </p>
            <div className="flex gap-2">
              <input aria-label="Amount" type="number" step="any" min="0" required value={amount} onChange={(e) => { setAmount(e.target.value); setStatus("idle"); resetQuote(); }} placeholder="0.00" className={`num min-w-0 flex-1 ${field}`} />
              {picker("From coin", from, setFrom)}
            </div>
            <p className="mt-2 text-xs text-muted">Available: <span className="num">{Number(available).toLocaleString("en-US", { maximumFractionDigits: 8 })} {from}</span></p>
          </div>

          <button type="button" onClick={() => { setFrom(to); setTo(from); setAmount(""); setStatus("idle"); setMessage(""); resetQuote(); }} className="mx-auto block rounded-full border border-line bg-surface-2 px-3 py-1 text-sm text-accent">⇅ Flip</button>

          <div>
            <p className="mb-2 text-xs text-muted">You get (estimate, 0.1% fee)</p>
            <div className="flex gap-2">
              <output className={`num min-w-0 flex-1 overflow-hidden ${field}`}>{estimate ? estimate.toFixed(8) : "0.00"}</output>
              {picker("To coin", to, setTo)}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs text-muted">Slippage tolerance</p>
            <div className="flex flex-wrap gap-2">
              {SLIPPAGE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSlippage(opt)}
                  className={`rounded-full px-3 py-1.5 text-sm font-bold ${slippage === opt ? "bg-accent text-accent-ink" : "border border-line bg-surface-2 text-muted hover:text-text"}`}
                  aria-pressed={slippage === opt}
                >
                  {opt}%
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-line bg-surface-2/60 p-4 text-sm">
            <div className="flex justify-between gap-4"><span className="text-muted">Rate</span><span className="num">{rate ? `1 ${from} ≈ ${rate.toFixed(8)} ${to}` : "—"}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted">Estimated receive</span><span className="num">{estimate ? `${estimate.toFixed(8)} ${to}` : "—"}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted">Minimum received ({slippage}%)</span><span className="num font-bold">{minimumReceived ? `${minimumReceived.toFixed(8)} ${to}` : "—"}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted">Quote status</span><span className={quoteExpired ? "text-down" : "text-up"}>{quoteExpired ? "Expired — refresh to continue" : "Live"}</span></div>
          </div>

          {wallets.length < 2 && <p className="text-sm text-muted">You need at least two wallet assets to swap.</p>}

          <button
            disabled={busy || from === to || !Number(amount) || quoteExpired || !rate}
            className="w-full rounded-full bg-accent py-2.5 font-bold text-accent-ink disabled:opacity-60"
          >
            {busy ? "Swapping…" : quoteExpired ? "Refresh quote to swap" : "Swap"}
          </button>

          <output className={`block min-h-5 text-sm ${status === "error" ? "text-down" : status === "success" ? "text-up" : "text-muted"}`} aria-live="polite">
            {message || (quoteExpired ? "This quote expired. Refresh to get a new rate before swapping." : "Review the minimum received before confirming.")}
          </output>
        </form>
      )}
    </AppShell>
  );
}
