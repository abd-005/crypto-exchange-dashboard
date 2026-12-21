"use client";
import { useEffect, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { pendingReward, useStaking, type UserStake } from "@/lib/useStaking";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useWallets } from "@/lib/useWallets";
import { newIdempotencyKey } from "@/lib/idempotency";

export default function Earn() {
  const { tickers, error } = useMarkets();
  const { state, pools, stakes, reload } = useStaking();
  const { wallets, reload: reloadWallets } = useWallets();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(0);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const t = setInterval(sync, 30000);
    return () => clearInterval(t);
  }, []);

  const available = (symbol: string) => wallets.find((w) => w.symbol === symbol)?.available ?? "0";
  const field = "rounded-xl border border-line bg-surface-2 px-3 py-2";

  async function run(key: string, fn: () => Promise<string | null>) {
    setBusy(key);
    setMessage("");
    const err = await fn();
    if (err) setMessage(err);
    await Promise.all([reload(), reloadWallets()]);
    setBusy(null);
  }

  async function stake(poolId: string) {
    const amount = amounts[poolId] ?? "";
    await run(`stake:${poolId}`, async () => {
      const { error: failed } = await supabase()!.rpc("stake", { p_pool_id: poolId, p_amount: amount, p_idem: newIdempotencyKey() });
      if (failed) return failed.message;
      setAmounts((a) => ({ ...a, [poolId]: "" }));
      return null;
    });
  }

  async function claim(stakeId: string) {
    await run(`claim:${stakeId}`, async () => {
      const { data, error: failed } = await supabase()!.rpc("claim_reward", { p_stake_id: stakeId, p_idem: newIdempotencyKey() });
      if (failed) return failed.message;
      setMessage(`Reward claimed: ${Number(data).toLocaleString("en-US", { maximumFractionDigits: 10 })}`);
      return null;
    });
  }

  async function unstake(stakeId: string) {
    await run(`unstake:${stakeId}`, async () => {
      const { data, error: failed } = await supabase()!.rpc("unstake", { p_stake_id: stakeId, p_idem: newIdempotencyKey() });
      if (failed) return failed.message;
      setMessage(`Unstaked. Reward paid: ${Number(data).toLocaleString("en-US", { maximumFractionDigits: 10 })}`);
      return null;
    });
  }

  const active = stakes.filter((s) => s.status === "active");
  const past = stakes.filter((s) => s.status !== "active");
  const reward = (s: UserStake) => pendingReward(s.principal, s.apy, s.last_reward_at, now);

  return (
    <AppShell title="Earn" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="space-y-5">
          <section className="hero rounded-[24px] p-6 text-white">
            <h2 className="text-sm text-white/85">Earn (test rewards)</h2>
            <p className="mt-2 text-2xl font-bold">Stake assets and claim APY rewards</p>
            <p className="mt-2 max-w-2xl text-sm text-white/85">Rewards are calculated in the database from elapsed time. Claiming or unstaking writes a ledger entry and updates your spot wallet.</p>
          </section>

          <section className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <h2 className="text-lg font-bold">Staking pools</h2>
              <p className="text-xs text-muted">APY shown as yearly rate</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {pools.map((p) => (
                <article key={p.id} className="card space-y-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted">{p.name}</p>
                      <p className="mt-1 text-xl font-bold">{p.symbol}</p>
                    </div>
                    <span className="rounded-full bg-accent/15 px-3 py-1 text-sm font-bold text-accent">{p.apy.toFixed(2)}% APY</span>
                  </div>
                  <p className="text-xs text-muted">Available: <span className="num text-foreground">{Number(available(p.symbol)).toLocaleString("en-US", { maximumFractionDigits: 8 })} {p.symbol}</span></p>
                  <p className="text-xs text-muted">Minimum: <span className="num text-foreground">{Number(p.min_stake).toLocaleString("en-US", { maximumFractionDigits: 8 })} {p.symbol}</span></p>
                  <div className="flex gap-2">
                    <input aria-label={`${p.symbol} stake amount`} type="number" step="any" min="0" value={amounts[p.id] ?? ""} onChange={(e) => setAmounts((a) => ({ ...a, [p.id]: e.target.value }))} placeholder="Amount" className={`num min-w-0 flex-1 ${field}`} />
                    <button type="button" onClick={() => setAmounts((a) => ({ ...a, [p.id]: available(p.symbol) }))} className="text-xs font-bold text-accent">Max</button>
                  </div>
                  <button type="button" disabled={busy === `stake:${p.id}` || !amounts[p.id]} onClick={() => stake(p.id)} className="w-full rounded-full bg-accent py-2.5 text-sm font-bold text-accent-ink disabled:opacity-60">
                    {busy === `stake:${p.id}` ? "Staking..." : "Stake"}
                  </button>
                </article>
              ))}
            </div>
            {pools.length === 0 && <p className="card p-5 text-sm text-muted">No active pools right now.</p>}
          </section>

          <section className="card overflow-x-auto p-5">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 className="font-bold">My active stakes</h2>
              <p className="text-xs text-muted">Pending reward updates every 30s</p>
            </div>
            {active.length === 0 ? <p className="text-sm text-muted">No active stakes yet. Stake from a pool above.</p> : (
              <table className="num w-full min-w-[760px] text-sm">
                <thead className="text-xs text-muted">
                  <tr><th className="py-2 text-left">Asset</th><th className="text-right">Principal</th><th className="text-right">APY</th><th className="text-right">Pending reward</th><th className="text-right">Claimed</th><th className="text-right">Actions</th></tr>
                </thead>
                <tbody>
                  {active.map((s) => {
                    const pending = reward(s);
                    return (
                      <tr key={s.id} className="border-t border-line">
                        <td className="py-3"><div className="font-bold">{s.symbol}</div><div className="text-xs text-muted">{s.name}</div></td>
                        <td className="text-right">{Number(s.principal).toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                        <td className="text-right">{s.apy.toFixed(2)}%</td>
                        <td className="text-right text-up">{pending.toLocaleString("en-US", { maximumFractionDigits: 10 })}</td>
                        <td className="text-right">{Number(s.reward_claimed).toLocaleString("en-US", { maximumFractionDigits: 10 })}</td>
                        <td className="text-right">
                          <div className="flex justify-end gap-2">
                            <button type="button" disabled={busy === `claim:${s.id}` || pending <= 0} onClick={() => claim(s.id)} className="rounded-full border border-line px-3 py-1.5 text-xs font-bold disabled:opacity-50">{busy === `claim:${s.id}` ? "Claiming..." : "Claim"}</button>
                            <button type="button" disabled={busy === `unstake:${s.id}`} onClick={() => unstake(s.id)} className="rounded-full bg-surface-2 px-3 py-1.5 text-xs font-bold disabled:opacity-50">{busy === `unstake:${s.id}` ? "Unstaking..." : "Unstake"}</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {past.length > 0 && (
            <section className="card overflow-x-auto p-5">
              <h2 className="mb-3 font-bold">Past stakes</h2>
              <table className="num w-full min-w-[560px] text-sm">
                <thead className="text-xs text-muted">
                  <tr><th className="py-2 text-left">Asset</th><th className="text-right">Principal</th><th className="text-right">Reward claimed</th><th className="text-right">Status</th></tr>
                </thead>
                <tbody>
                  {past.map((s) => (
                    <tr key={s.id} className="border-t border-line">
                      <td className="py-2 font-bold">{s.symbol}</td>
                      <td className="text-right">{Number(s.principal).toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                      <td className="text-right">{Number(s.reward_claimed).toLocaleString("en-US", { maximumFractionDigits: 10 })}</td>
                      <td className="text-right capitalize text-muted">{s.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <output className="block text-sm">{message}</output>
          <p className="text-xs text-muted">Note: reward display is an estimate from pool APY and elapsed time; the actual claim amount is calculated by the database at the moment you claim.</p>
        </div>
      )}
    </AppShell>
  );
}
