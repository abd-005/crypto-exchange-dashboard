"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { useDisplay } from "@/components/DisplayProvider";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useWallets } from "@/lib/useWallets";
import { newIdempotencyKey } from "@/lib/idempotency";

type Tab = "deposit" | "withdraw" | "transfer" | "ledger";
type WithdrawStep = "form" | "review" | "result";
type Whitelist = Record<string, string[]>;

const WHITELIST_KEY = "nexa.withdraw.whitelist.v1";

function loadWhitelist(): Whitelist {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(WHITELIST_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Whitelist = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === "string" && Array.isArray(v)) {
        out[k] = v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveWhitelist(value: Whitelist) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(WHITELIST_KEY, JSON.stringify(value));
}

export default function Wallets() {
  const { tickers, error } = useMarkets();
  const { money } = useDisplay();
  const { state, wallets, entries, reload } = useWallets(500);
  const [tab, setTab] = useState<Tab>("deposit");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [symbol, setSymbol] = useState("USDT");
  const [amount, setAmount] = useState("");
  const [address, setAddress] = useState("");
  const [recipient, setRecipient] = useState("");
  const [hideZero, setHideZero] = useState(false);
  const [ledgerType, setLedgerType] = useState("all");
  const [ledgerSymbol, setLedgerSymbol] = useState("all");
  const [whitelist, setWhitelist] = useState<Whitelist>({});
  const [whitelistReady, setWhitelistReady] = useState(false);
  const [newWhitelistAddress, setNewWhitelistAddress] = useState("");
  const [withdrawStep, setWithdrawStep] = useState<WithdrawStep>("form");
  const [withdrawResult, setWithdrawResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    // One-time client-only hydration from localStorage; avoids SSR mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWhitelist(loadWhitelist());
    setWhitelistReady(true);
  }, []);

  useEffect(() => {
    if (whitelistReady) saveWhitelist(whitelist);
  }, [whitelist, whitelistReady]);

  const price = (s: string) => (s === "USDT" ? 1 : (tickers.find((t) => t.symbol === s)?.price ?? 0));
  const total = wallets.reduce((sum, w) => sum + (Number(w.available) + Number(w.locked)) * price(w.symbol), 0);
  const selected = wallets.find((w) => w.symbol === symbol) ?? wallets[0];
  const visibleWallets = hideZero ? wallets.filter((w) => Number(w.available) > 0 || Number(w.locked) > 0) : wallets;
  const filteredEntries = useMemo(
    () => entries.filter((e) => (ledgerType === "all" || e.type === ledgerType) && (ledgerSymbol === "all" || e.symbol === ledgerSymbol)),
    [entries, ledgerType, ledgerSymbol],
  );
  const savedAddresses = whitelist[symbol] ?? [];
  const field = "rounded-xl border border-line bg-surface-2 px-3 py-2";

  function resetWithdrawFlow() {
    setWithdrawStep("form");
    setWithdrawResult(null);
  }

  function selectSymbol(next: string) {
    setSymbol(next);
    resetWithdrawFlow();
  }

  async function claim() {
    setBusy(true);
    const { error: failed } = await supabase()!.rpc("claim_faucet", { p_idem: newIdempotencyKey() });
    setMessage(failed ? failed.message : "1,000 test USDT added.");
    await reload();
    setBusy(false);
  }

  async function ensureAddress() {
    setBusy(true);
    const { data, error: failed } = await supabase()!.rpc("ensure_deposit_address", { p_symbol: symbol });
    setMessage(failed ? failed.message : `Deposit address ready for ${symbol}.`);
    if (!failed && typeof data === "string") setAddress(data);
    await reload();
    setBusy(false);
  }

  function saveAddressToWhitelist(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return;
    setWhitelist((prev) => {
      const existing = prev[symbol] ?? [];
      if (existing.includes(trimmed)) return prev;
      return { ...prev, [symbol]: [...existing, trimmed] };
    });
    setNewWhitelistAddress("");
    setMessage(`Saved ${symbol} withdrawal address to whitelist.`);
  }

  function removeWhitelistedAddress(value: string) {
    setWhitelist((prev) => {
      const existing = prev[symbol] ?? [];
      return { ...prev, [symbol]: existing.filter((a) => a !== value) };
    });
    if (address === value) setAddress("");
    setMessage("Removed address from whitelist.");
  }

  function beginWithdrawReview(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    setWithdrawResult(null);
    const amt = Number(amount);
    const available = Number(selected?.available ?? 0);
    if (!amount || !Number.isFinite(amt) || amt <= 0) {
      setMessage("Enter a valid withdrawal amount.");
      return;
    }
    if (amt > available) {
      setMessage(`Amount exceeds available ${symbol} balance.`);
      return;
    }
    if (!address.trim()) {
      setMessage("Enter a destination address.");
      return;
    }
    setWithdrawStep("review");
  }

  async function confirmWithdraw() {
    setBusy(true);
    setMessage("");
    const { data, error: failed } = await supabase()!.rpc("request_withdrawal", { p_symbol: symbol, p_amount: amount, p_address: address, p_idem: newIdempotencyKey() });
    if (failed) {
      setWithdrawResult({ ok: false, text: failed.message });
      setWithdrawStep("result");
      setBusy(false);
      return;
    }
    const row = data as { request_id?: string } | null;
    const ref = row?.request_id ? ` Request ID: ${row.request_id}.` : "";
    setWithdrawResult({ ok: true, text: `Withdrawal pending for ${amount} ${symbol} to ${address}.${ref}` });
    setWithdrawStep("result");
    setAmount("");
    // keep address selected for convenience (it's whitelisted/used) but user can clear
    await reload();
    setBusy(false);
  }

  async function submitTransfer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error: failed } = await supabase()!.rpc("transfer_funds", { p_recipient_email: recipient, p_symbol: symbol, p_amount: amount, p_idem: newIdempotencyKey() });
    setMessage(failed ? failed.message : `Transferred ${amount} ${symbol} to ${recipient}.`);
    if (!failed) { setAmount(""); setRecipient(""); }
    await reload();
    setBusy(false);
  }

  function exportLedgerCsv() {
    const lines = [
      "id,time,type,symbol,amount,ref_id",
      ...filteredEntries.map((e) => [e.id, e.at, e.type, e.symbol, e.amount, e.refId ?? ""].join(",")),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "nexa-ledger.csv" });
    link.click();
    URL.revokeObjectURL(url);
    setMessage(`Exported ${filteredEntries.length} ledger rows.`);
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "deposit", label: "Deposit" },
    { id: "withdraw", label: "Withdraw" },
    { id: "transfer", label: "Transfer" },
    { id: "ledger", label: "Ledger" },
  ];

  return (
    <AppShell title="Wallets" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="space-y-5">
          <section className="hero rounded-[24px] p-6 text-white">
            <h2 className="text-sm text-white/85">Spot balance (test money)</h2>
            <p className="num mt-2 text-3xl font-bold">{tickers.length ? money(total) : "—"}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button onClick={claim} disabled={busy} className="rounded-full bg-black/30 px-4 py-2 text-sm font-bold disabled:opacity-60">
                {busy ? "Working..." : "Get 1,000 test USDT"}
              </button>
              <Link href="/swap" className="rounded-full bg-black/30 px-4 py-2 text-sm font-bold">Swap</Link>
              <output className="text-sm text-white/90">{message}</output>
            </div>
          </section>

          <section className="card p-5">
            <div className="mb-4 flex flex-wrap gap-2">
              {tabs.map((t) => (
                <button key={t.id} onClick={() => { setTab(t.id); setMessage(""); resetWithdrawFlow(); }} className={`rounded-full px-4 py-2 text-sm font-bold ${tab === t.id ? "bg-accent text-accent-ink" : "border border-line bg-surface-2"}`}>
                  {t.label}
                </button>
              ))}
            </div>

            {tab === "deposit" && (
              <div className="space-y-4">
                <p className="text-sm text-muted">Sandbox deposit: generate an address for the selected asset. Real chain deposits are not enabled in this demo.</p>
                <div className="flex flex-wrap gap-2">
                  <select aria-label="Deposit asset" value={symbol} onChange={(e) => selectSymbol(e.target.value)} className={field}>
                    {wallets.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
                  </select>
                  <button onClick={ensureAddress} disabled={busy} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-ink disabled:opacity-60">Get deposit address</button>
                </div>
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-muted">Deposit address ({symbol})</span>
                  <input readOnly value={selected?.depositAddress ?? address} className={`w-full ${field}`} placeholder="Generate an address" />
                </label>
              </div>
            )}

            {tab === "withdraw" && (
              <div className="max-w-2xl space-y-5">
                <p className="text-sm text-muted">Sandbox withdrawal request: funds are locked now and the request stays pending for admin review. Confirm the destination carefully.</p>

                <div className="rounded-2xl border border-line bg-surface-2/50 p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold">Address whitelist</h3>
                      <p className="text-xs text-muted">Saved locally for this browser. Select a trusted address before withdrawing.</p>
                    </div>
                    <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-muted">{savedAddresses.length} saved</span>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      aria-label="New whitelist address"
                      value={newWhitelistAddress}
                      onChange={(e) => setNewWhitelistAddress(e.target.value)}
                      className={`min-w-0 flex-1 ${field}`}
                      placeholder={`Save a ${symbol} address`}
                    />
                    <button type="button" onClick={() => saveAddressToWhitelist(newWhitelistAddress)} className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-bold">
                      Save address
                    </button>
                  </div>

                  {savedAddresses.length > 0 ? (
                    <ul className="mt-3 space-y-2">
                      {savedAddresses.map((saved) => (
                        <li key={saved} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${address === saved ? "border-accent/50 bg-accent/10" : "border-line bg-surface"}`}>
                          <button type="button" onClick={() => { setAddress(saved); resetWithdrawFlow(); }} className="min-w-0 flex-1 text-left">
                            <span className="block truncate text-sm">{saved}</span>
                            <span className="block text-xs text-muted">{address === saved ? "Selected for withdrawal" : "Use this address"}</span>
                          </button>
                          <button type="button" onClick={() => removeWhitelistedAddress(saved)} className="rounded-full px-2 py-1 text-xs text-muted hover:text-down" aria-label={`Remove ${saved}`}>
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm text-muted">No saved addresses for {symbol} yet. Add one to reduce copy/paste mistakes.</p>
                  )}
                </div>

                {withdrawStep === "form" && (
                  <form onSubmit={beginWithdrawReview} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-sm">
                        <span className="mb-1 block text-xs text-muted">Asset</span>
                        <select aria-label="Withdraw asset" value={symbol} onChange={(e) => selectSymbol(e.target.value)} className={`w-full ${field}`}>
                          {wallets.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
                        </select>
                      </label>
                      <label className="text-sm">
                        <span className="mb-1 block text-xs text-muted">Amount (available {Number(selected?.available ?? 0)})</span>
                        <input aria-label="Withdraw amount" type="number" step="any" min="0" required value={amount} onChange={(e) => { setAmount(e.target.value); resetWithdrawFlow(); }} className={`num w-full ${field}`} />
                      </label>
                    </div>
                    <label className="block text-sm">
                      <span className="mb-1 block text-xs text-muted">Destination address</span>
                      <input aria-label="Destination address" required value={address} onChange={(e) => { setAddress(e.target.value); resetWithdrawFlow(); }} className={`w-full ${field}`} placeholder="Paste or select a whitelisted address" />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button disabled={busy} className="rounded-full bg-accent px-5 py-2.5 font-bold text-accent-ink disabled:opacity-60">Review withdrawal</button>
                      <button type="button" onClick={() => saveAddressToWhitelist(address)} className="rounded-full border border-line bg-surface-2 px-4 py-2.5 text-sm font-bold">Save current address</button>
                    </div>
                  </form>
                )}

                {withdrawStep === "review" && (
                  <div className="space-y-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                    <div>
                      <p className="text-sm font-bold text-amber-200">Review withdrawal</p>
                      <p className="text-xs text-muted">Step 2 of 3: confirm the details. Submitting will lock funds and create a pending withdrawal request.</p>
                    </div>
                    <dl className="grid gap-3 text-sm sm:grid-cols-2">
                      <div><dt className="text-xs text-muted">Asset</dt><dd className="font-bold">{symbol}</dd></div>
                      <div><dt className="text-xs text-muted">Amount</dt><dd className="num font-bold">{Number(amount).toLocaleString("en-US", { maximumFractionDigits: 8 })} {symbol}</dd></div>
                      <div className="sm:col-span-2"><dt className="text-xs text-muted">Destination address</dt><dd className="break-all font-medium">{address}</dd></div>
                      <div className="sm:col-span-2"><dt className="text-xs text-muted">Whitelist status</dt><dd className={savedAddresses.includes(address.trim()) ? "text-up" : "text-amber-200"}>{savedAddresses.includes(address.trim()) ? "Address is in your local whitelist." : "Address is not in your local whitelist. You can still proceed, but double-check it."}</dd></div>
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setWithdrawStep("form")} className="rounded-full border border-line bg-surface-2 px-4 py-2.5 text-sm font-bold">Back</button>
                      <button type="button" onClick={confirmWithdraw} disabled={busy} className="rounded-full bg-accent px-5 py-2.5 font-bold text-accent-ink disabled:opacity-60">
                        {busy ? "Submitting..." : "Confirm withdrawal"}
                      </button>
                    </div>
                  </div>
                )}

                {withdrawStep === "result" && withdrawResult && (
                  <div className={`space-y-3 rounded-2xl border p-4 ${withdrawResult.ok ? "border-emerald-500/30 bg-emerald-500/5" : "border-rose-500/30 bg-rose-500/5"}`}>
                    <p className={`text-sm font-bold ${withdrawResult.ok ? "text-up" : "text-down"}`}>{withdrawResult.ok ? "Withdrawal submitted" : "Withdrawal failed"}</p>
                    <p className="text-sm text-muted">{withdrawResult.text}</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => { resetWithdrawFlow(); if (withdrawResult.ok) setAddress(""); }} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-ink">
                        {withdrawResult.ok ? "New withdrawal" : "Try again"}
                      </button>
                      {!withdrawResult.ok && <button type="button" onClick={() => setWithdrawStep("review")} className="rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-bold">Back to review</button>}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "transfer" && (
              <form onSubmit={submitTransfer} className="max-w-lg space-y-4">
                <p className="text-sm text-muted">Internal transfer between Nexa users. This is atomic: both ledgers update together or not at all.</p>
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-muted">Recipient email</span>
                  <input aria-label="Recipient email" type="email" required value={recipient} onChange={(e) => setRecipient(e.target.value)} className={`w-full ${field}`} placeholder="user@example.com" />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted">Asset</span>
                    <select aria-label="Transfer asset" value={symbol} onChange={(e) => selectSymbol(e.target.value)} className={`w-full ${field}`}>
                      {wallets.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted">Amount (available {Number(selected?.available ?? 0)})</span>
                    <input aria-label="Transfer amount" type="number" step="any" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} className={`num w-full ${field}`} />
                  </label>
                </div>
                <button disabled={busy} className="rounded-full bg-accent px-5 py-2.5 font-bold text-accent-ink disabled:opacity-60">{busy ? "Transferring..." : "Transfer funds"}</button>
              </form>
            )}

            {tab === "ledger" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted">Type</span>
                    <select aria-label="Ledger type filter" value={ledgerType} onChange={(e) => setLedgerType(e.target.value)} className={field}>
                      {["all", "deposit", "withdraw", "trade", "swap", "transfer", "fee", "stake"].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs text-muted">Coin</span>
                    <select aria-label="Ledger coin filter" value={ledgerSymbol} onChange={(e) => setLedgerSymbol(e.target.value)} className={field}>
                      <option value="all">all</option>
                      {wallets.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
                    </select>
                  </label>
                  <button onClick={exportLedgerCsv} className="rounded-full border border-line bg-surface-2 px-4 py-2 text-sm">Export CSV</button>
                </div>
                {filteredEntries.length === 0 ? <p className="text-sm text-muted">No ledger rows match this filter.</p> : (
                  <div className="overflow-x-auto">
                    <table className="num w-full text-sm">
                      <thead className="text-xs text-muted">
                        <tr><th className="text-left">Time</th><th className="text-left">Type</th><th className="text-left">Coin</th><th className="text-right">Amount</th><th className="text-left">Ref</th></tr>
                      </thead>
                      <tbody>
                        {filteredEntries.map((e) => (
                          <tr key={e.id} className="border-t border-line">
                            <td className="py-2 text-xs text-muted">{new Date(e.at).toLocaleString()}</td>
                            <td className="capitalize">{e.type}</td>
                            <td className="font-bold">{e.symbol}</td>
                            <td className={`text-right ${e.amount >= 0 ? "text-up" : "text-down"}`}>{e.amount >= 0 ? "+" : ""}{e.amount.toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                            <td className="max-w-[140px] truncate text-xs text-muted">{e.refId ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="card overflow-x-auto p-5">
            <div className="mb-2 flex items-center gap-3">
              <h2 className="font-bold">Balances</h2>
              <label className="ml-auto flex items-center gap-2 text-xs text-muted">
                <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
                Hide zero balances
              </label>
            </div>
            <table className="num w-full text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="text-left">Coin</th><th className="text-right">Available</th><th className="text-right">Locked</th><th className="text-right">Value</th></tr>
              </thead>
              <tbody>
                {visibleWallets.map((w) => (
                  <tr key={w.symbol} className="border-t border-line">
                    <td className="py-2 font-bold">{w.symbol}</td>
                    <td className="text-right">{Number(w.available).toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                    <td className="text-right">{Number(w.locked).toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                    <td className="text-right">{price(w.symbol) ? money((Number(w.available) + Number(w.locked)) * price(w.symbol)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </AppShell>
  );
}
