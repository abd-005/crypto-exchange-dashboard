"use client";
import { useCallback, useEffect, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { newIdempotencyKey } from "@/lib/idempotency";

type RoleState = "loading" | "signed-out" | "forbidden" | "ready" | "error";

type KycRow = {
  id: string; user_email: string; full_name: string; country: string; document_type: string;
  status: string; created_at: string; review_notes: string | null;
  document_front_path: string; document_back_path: string | null; selfie_path: string | null;
};

type WithdrawalRow = { id: string; user_email: string; symbol: string; amount: number; address: string; status: string; created_at: string };
type AssetRow = { id: number; symbol: string; name: string; decimals: number; min_withdraw: number; withdraw_fee: number; is_active: boolean };
type PoolRow = { id: string; symbol: string; name: string; apy: number; min_stake: number; is_active: boolean };
type PairRow = { id: number; base_symbol: string; quote_symbol: string; is_active: boolean; sort_order: number };
type AuditRow = { id: number; actor_id: string | null; actor_email: string | null; action: string; target_type: string; target_id: string; created_at: string; details: unknown };

const field = "rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm";

export default function AdminPage() {
  const { tickers, error } = useMarkets();
  const [state, setState] = useState<RoleState>("loading");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const [kyc, setKyc] = useState<KycRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [pools, setPools] = useState<PoolRow[]>([]);
  const [pairs, setPairs] = useState<PairRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [auditMissing, setAuditMissing] = useState(false);

  const [kycNotes, setKycNotes] = useState<Record<string, string>>({});
  const [wNotes, setWNotes] = useState<Record<string, string>>({});

  const [assetForm, setAssetForm] = useState({ symbol: "", name: "", decimals: "8", min_withdraw: "0", withdraw_fee: "0", is_active: true });
  const [poolForm, setPoolForm] = useState({ id: "", symbol: "USDT", name: "", apy: "", min_stake: "0", is_active: true });
  const [pairForm, setPairForm] = useState({ base_symbol: "BTC", quote_symbol: "USDT", is_active: true, sort_order: "100" });

  const load = useCallback(async () => {
    const client = supabase();
    if (!client) return setState("signed-out");
    const { data: auth } = await client.auth.getSession();
    if (!auth.session) return setState("signed-out");
    const { data: profile, error: pErr } = await client.from("profiles").select("role").eq("id", auth.session.user.id).single();
    if (pErr) return setState("error");
    if ((profile as { role?: string } | null)?.role !== "admin") return setState("forbidden");

    const [k, w, a, p, pr, al] = await Promise.all([
      client.rpc("admin_list_kyc", { p_status: "pending" }),
      client.rpc("admin_list_withdrawals", { p_status: "pending" }),
      client.rpc("admin_list_assets"),
      client.rpc("admin_list_pools"),
      client.rpc("admin_list_pairs"),
      client.rpc("admin_list_audit_logs", { p_limit: 100 }),
    ]);
    if (k.error || w.error || a.error || p.error || pr.error) {
      setMsg(k.error?.message || w.error?.message || a.error?.message || p.error?.message || pr.error?.message || "Load failed");
      // still allow page if only audit missing
    }
    setKyc((k.data as KycRow[] | null) ?? []);
    setWithdrawals((w.data as WithdrawalRow[] | null) ?? []);
    setAssets((a.data as AssetRow[] | null) ?? []);
    setPools((p.data as PoolRow[] | null) ?? []);
    setPairs((pr.data as PairRow[] | null) ?? []);
    if (al.error) {
      // Tolerant: audit_logs may be absent in parallel-branch env.
      setAuditMissing(true);
      setAudit([]);
    } else {
      const rows = (al.data as AuditRow[] | null) ?? [];
      setAudit(rows);
      setAuditMissing(false);
    }
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load fetches then sets state
    void load();
  }, [load]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key); setMsg("");
    try { await fn(); await load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Action failed"); }
    finally { setBusy(null); }
  }

  async function reviewKyc(id: string, status: "approved" | "rejected") {
    await run(`kyc:${id}:${status}`, async () => {
      const { error } = await supabase()!.rpc("admin_review_kyc", { p_submission_id: id, p_status: status, p_notes: kycNotes[id] || null });
      if (error) throw error;
      setMsg(`KYC ${status}.`);
    });
  }

  async function reviewWithdrawal(id: string, status: "completed" | "rejected") {
    await run(`wd:${id}:${status}`, async () => {
      const { error } = await supabase()!.rpc("admin_review_withdrawal", { p_request_id: id, p_status: status, p_notes: wNotes[id] || null, p_idem: newIdempotencyKey() });
      if (error) throw error;
      setMsg(status === "rejected" ? "Withdrawal rejected and user refunded." : "Withdrawal marked completed.");
    });
  }

  async function openDoc(path: string) {
    const client = supabase();
    if (!client) return;
    setMsg("");
    const { data, error } = await client.storage.from("kyc-documents").createSignedUrl(path, 120);
    if (error) { setMsg(error.message); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function saveAsset(e: React.FormEvent) {
    e.preventDefault();
    await run("asset", async () => {
      const { error } = await supabase()!.rpc("admin_upsert_asset", {
        p_symbol: assetForm.symbol, p_name: assetForm.name, p_decimals: Number(assetForm.decimals),
        p_min_withdraw: assetForm.min_withdraw, p_withdraw_fee: assetForm.withdraw_fee, p_is_active: assetForm.is_active,
      });
      if (error) throw error;
      setMsg("Asset saved.");
      setAssetForm({ symbol: "", name: "", decimals: "8", min_withdraw: "0", withdraw_fee: "0", is_active: true });
    });
  }

  async function savePool(e: React.FormEvent) {
    e.preventDefault();
    await run("pool", async () => {
      const { error } = await supabase()!.rpc("admin_upsert_pool", {
        p_id: poolForm.id || null, p_symbol: poolForm.symbol, p_name: poolForm.name,
        p_apy: Number(poolForm.apy), p_min_stake: poolForm.min_stake, p_is_active: poolForm.is_active,
      });
      if (error) throw error;
      setMsg("Pool saved.");
      setPoolForm({ id: "", symbol: "USDT", name: "", apy: "", min_stake: "0", is_active: true });
    });
  }

  async function savePair(e: React.FormEvent) {
    e.preventDefault();
    await run("pair", async () => {
      const { error } = await supabase()!.rpc("admin_upsert_pair", {
        p_base_symbol: pairForm.base_symbol, p_quote_symbol: pairForm.quote_symbol,
        p_is_active: pairForm.is_active, p_sort_order: Number(pairForm.sort_order),
      });
      if (error) throw error;
      setMsg("Pair saved.");
    });
  }

  if (state !== "ready") {
    const gateState = state === "forbidden" ? "error" : state === "loading" ? "loading" : state === "signed-out" ? "signed-out" : "error";
    return (
      <AppShell title="Admin" tickers={tickers} error={error}>
        {state === "forbidden" ? (
          <section className="card p-6 text-sm"><p className="text-down font-bold">Admin access required.</p><p className="mt-2 text-muted">This page is role-gated. Your account does not have admin role.</p></section>
        ) : <AccountGate state={gateState} />}
      </AppShell>
    );
  }

  return (
    <AppShell title="Admin" tickers={tickers} error={error}>
      <div className="space-y-5">
        {msg && <p className="card p-3 text-sm">{msg}</p>}

        <section className="card p-5">
          <h2 className="text-lg font-bold">KYC queue (pending)</h2>
          {kyc.length === 0 ? <p className="mt-2 text-sm text-muted">No pending KYC submissions.</p> : (
            <div className="mt-3 space-y-3">
              {kyc.map((k) => (
                <div key={k.id} className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold">{k.full_name} <span className="font-normal text-muted">({k.user_email})</span></p>
                      <p className="text-muted">{k.country} · {k.document_type} · {new Date(k.created_at).toLocaleString()}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => openDoc(k.document_front_path)} className="rounded-full border border-line px-3 py-1 text-xs">Front</button>
                      {k.document_back_path ? <button onClick={() => openDoc(k.document_back_path!)} className="rounded-full border border-line px-3 py-1 text-xs">Back</button> : null}
                      {k.selfie_path ? <button onClick={() => openDoc(k.selfie_path!)} className="rounded-full border border-line px-3 py-1 text-xs">Selfie</button> : null}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <input aria-label="KYC notes" placeholder="Review notes (optional)" value={kycNotes[k.id] ?? ""} onChange={(e) => setKycNotes((m) => ({ ...m, [k.id]: e.target.value }))} className={`min-w-[220px] flex-1 ${field}`} />
                    <button disabled={busy === `kyc:${k.id}:approved`} onClick={() => reviewKyc(k.id, "approved")} className="rounded-full bg-up px-4 py-2 text-xs font-bold text-accent-ink disabled:opacity-60">Approve</button>
                    <button disabled={busy === `kyc:${k.id}:rejected`} onClick={() => reviewKyc(k.id, "rejected")} className="rounded-full bg-down px-4 py-2 text-xs font-bold text-white disabled:opacity-60">Reject</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="text-lg font-bold">Withdrawal queue (pending)</h2>
          <p className="mt-1 text-xs text-muted">Reject refunds the locked amount back to available and appends a ledger entry (atomic, server-side).</p>
          {withdrawals.length === 0 ? <p className="mt-2 text-sm text-muted">No pending withdrawals.</p> : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-xs text-muted"><tr><th className="py-2 text-left">User</th><th className="text-left">Asset</th><th className="text-right">Amount</th><th className="text-left">Address</th><th className="text-left">Action</th></tr></thead>
                <tbody>
                  {withdrawals.map((w) => (
                    <tr key={w.id} className="border-t border-line align-top">
                      <td className="py-2"><div>{w.user_email}</div><div className="text-xs text-muted">{new Date(w.created_at).toLocaleString()}</div></td>
                      <td className="font-bold">{w.symbol}</td>
                      <td className="num text-right">{Number(w.amount).toLocaleString("en-US", { maximumFractionDigits: 10 })}</td>
                      <td className="max-w-[220px] truncate text-xs text-muted">{w.address}</td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-2">
                          <input aria-label="Withdrawal notes" placeholder="Notes" value={wNotes[w.id] ?? ""} onChange={(e) => setWNotes((m) => ({ ...m, [w.id]: e.target.value }))} className={field} />
                          <button disabled={busy === `wd:${w.id}:completed`} onClick={() => reviewWithdrawal(w.id, "completed")} className="rounded-full bg-up px-3 py-1.5 text-xs font-bold text-accent-ink disabled:opacity-60">Complete</button>
                          <button disabled={busy === `wd:${w.id}:rejected`} onClick={() => reviewWithdrawal(w.id, "rejected")} className="rounded-full bg-down px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">Reject+Refund</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="grid gap-5 xl:grid-cols-3">
          <div className="card p-5">
            <h2 className="font-bold">Asset config</h2>
            <form onSubmit={saveAsset} className="mt-3 space-y-2">
              <input aria-label="Asset symbol" placeholder="Symbol (e.g. BTC)" value={assetForm.symbol} onChange={(e) => setAssetForm({ ...assetForm, symbol: e.target.value })} className={`w-full ${field}`} required />
              <input aria-label="Asset name" placeholder="Name" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className={`w-full ${field}`} required />
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Decimals" placeholder="Decimals" type="number" value={assetForm.decimals} onChange={(e) => setAssetForm({ ...assetForm, decimals: e.target.value })} className={field} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={assetForm.is_active} onChange={(e) => setAssetForm({ ...assetForm, is_active: e.target.checked })} />Active</label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Min withdraw" placeholder="Min withdraw" value={assetForm.min_withdraw} onChange={(e) => setAssetForm({ ...assetForm, min_withdraw: e.target.value })} className={field} />
                <input aria-label="Withdraw fee" placeholder="Withdraw fee" value={assetForm.withdraw_fee} onChange={(e) => setAssetForm({ ...assetForm, withdraw_fee: e.target.value })} className={field} />
              </div>
              <button disabled={busy === "asset"} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-ink disabled:opacity-60">Save asset</button>
            </form>
            <div className="mt-3 max-h-48 overflow-auto text-xs text-muted">
              {assets.map((a) => <div key={a.id} className="flex justify-between border-t border-line py-1"><span>{a.symbol}</span><span>{a.is_active ? "active" : "off"} · fee {Number(a.withdraw_fee)}</span></div>)}
            </div>
          </div>

          <div className="card p-5">
            <h2 className="font-bold">Staking pool config</h2>
            <form onSubmit={savePool} className="mt-3 space-y-2">
              <input aria-label="Pool id" placeholder="Pool ID (blank = create)" value={poolForm.id} onChange={(e) => setPoolForm({ ...poolForm, id: e.target.value })} className={`w-full ${field}`} />
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Pool symbol" placeholder="Asset symbol" value={poolForm.symbol} onChange={(e) => setPoolForm({ ...poolForm, symbol: e.target.value })} className={field} required />
                <input aria-label="Pool APY" placeholder="APY %" type="number" step="any" value={poolForm.apy} onChange={(e) => setPoolForm({ ...poolForm, apy: e.target.value })} className={field} required />
              </div>
              <input aria-label="Pool name" placeholder="Name" value={poolForm.name} onChange={(e) => setPoolForm({ ...poolForm, name: e.target.value })} className={`w-full ${field}`} required />
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Pool min stake" placeholder="Min stake" value={poolForm.min_stake} onChange={(e) => setPoolForm({ ...poolForm, min_stake: e.target.value })} className={field} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={poolForm.is_active} onChange={(e) => setPoolForm({ ...poolForm, is_active: e.target.checked })} />Active</label>
              </div>
              <button disabled={busy === "pool"} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-ink disabled:opacity-60">Save pool</button>
            </form>
            <div className="mt-3 max-h-48 overflow-auto text-xs text-muted">
              {pools.map((p) => <button key={p.id} type="button" onClick={() => setPoolForm({ id: p.id, symbol: p.symbol, name: p.name, apy: String(p.apy), min_stake: String(p.min_stake), is_active: p.is_active })} className="flex w-full justify-between border-t border-line py-1 text-left hover:text-foreground"><span>{p.symbol} · {p.name}</span><span>{Number(p.apy)}%</span></button>)}
            </div>
          </div>

          <div className="card p-5">
            <h2 className="font-bold">Market pair config</h2>
            <form onSubmit={savePair} className="mt-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Base symbol" placeholder="Base (BTC)" value={pairForm.base_symbol} onChange={(e) => setPairForm({ ...pairForm, base_symbol: e.target.value })} className={field} required />
                <input aria-label="Quote symbol" placeholder="Quote (USDT)" value={pairForm.quote_symbol} onChange={(e) => setPairForm({ ...pairForm, quote_symbol: e.target.value })} className={field} required />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Sort order" placeholder="Sort order" type="number" value={pairForm.sort_order} onChange={(e) => setPairForm({ ...pairForm, sort_order: e.target.value })} className={field} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pairForm.is_active} onChange={(e) => setPairForm({ ...pairForm, is_active: e.target.checked })} />Active</label>
              </div>
              <button disabled={busy === "pair"} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-ink disabled:opacity-60">Save pair</button>
            </form>
            <div className="mt-3 max-h-48 overflow-auto text-xs text-muted">
              {pairs.map((p) => <div key={p.id} className="flex justify-between border-t border-line py-1"><span>{p.base_symbol}/{p.quote_symbol}</span><span>{p.is_active ? "active" : "off"} · #{p.sort_order}</span></div>)}
            </div>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-lg font-bold">Audit log</h2>
          {auditMissing ? <p className="mt-2 text-sm text-muted">Audit log table is not available in this environment (tolerated; Block E may own it).</p> : audit.length === 0 ? <p className="mt-2 text-sm text-muted">No audit entries.</p> : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-xs text-muted"><tr><th className="py-2 text-left">Time</th><th className="text-left">Actor</th><th className="text-left">Action</th><th className="text-left">Target</th><th className="text-left">Details</th></tr></thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id} className="border-t border-line align-top">
                      <td className="py-2 text-xs text-muted">{new Date(a.created_at).toLocaleString()}</td>
                      <td className="text-xs">{a.actor_email ?? a.actor_id ?? "-"}</td>
                      <td className="font-medium">{a.action}</td>
                      <td className="text-xs text-muted">{a.target_type}:{a.target_id}</td>
                      <td className="max-w-[320px] truncate text-xs text-muted">{JSON.stringify(a.details)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
