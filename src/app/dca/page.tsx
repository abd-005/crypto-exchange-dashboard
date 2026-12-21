"use client";
import { useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import { FadeIn } from "@/components/Motion";
import { useMarkets } from "@/lib/useMarkets";
import { useDisplay } from "@/components/DisplayProvider";
import { useToast } from "@/lib/uiStore";
import { pct } from "@/lib/markets";

type Plan = {
  id: string;
  symbol: string;
  amountUsd: number;
  everyDays: number;
  months: number;
  createdAt: string;
  active: boolean;
};

const STORAGE_KEY = "nexa.dca.plans";
const DEFAULTS = { symbol: "BTC", amountUsd: 50, everyDays: 7, months: 12 };

function loadPlans(): Plan[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Plan[]) : [];
  } catch {
    return [];
  }
}

function savePlans(plans: Plan[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(plans)); } catch {}
}

function project(plan: Plan, price: number) {
  const purchases = Math.max(1, Math.floor((plan.months * 30) / Math.max(plan.everyDays, 1)));
  const totalInvested = purchases * plan.amountUsd;
  // Conservative illustrative projection: 0% / 8% / 20% annualized scenarios. Not a promise.
  const scenarios = [0, 0.08, 0.2].map((annual) => {
    let value = 0;
    for (let i = 0; i < purchases; i++) {
      const yearsRemaining = ((purchases - i) * plan.everyDays) / 365;
      value += (plan.amountUsd / Math.max(price, 1e-9)) * Math.max(price, 1e-9) * Math.pow(1 + annual, yearsRemaining);
    }
    return { annual, value, pnl: value - totalInvested };
  });
  const unitsNow = totalInvested / Math.max(price, 1e-9);
  return { purchases, totalInvested, unitsNow, scenarios };
}

export default function DcaPage() {
  const { tickers, error } = useMarkets();
  const { money } = useDisplay();
  const toast = useToast();
  const [plans, setPlans] = useState<Plan[]>(() => loadPlans());
  const [form, setForm] = useState(DEFAULTS);

  const symbols = useMemo(() => {
    const list = tickers.map((t) => t.symbol);
    return list.length ? list : ["BTC", "ETH", "SOL", "BNB", "USDT"];
  }, [tickers]);

  function addPlan(e: React.FormEvent) {
    e.preventDefault();
    const amountUsd = Number(form.amountUsd);
    const everyDays = Number(form.everyDays);
    const months = Number(form.months);
    if (!form.symbol || !Number.isFinite(amountUsd) || amountUsd <= 0 || !Number.isFinite(everyDays) || everyDays < 1 || !Number.isFinite(months) || months < 1) {
      toast.error("Enter a valid DCA plan.");
      return;
    }
    const plan: Plan = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, symbol: form.symbol, amountUsd, everyDays, months, createdAt: new Date().toISOString(), active: true };
    const next = [plan, ...plans];
    setPlans(next);
    savePlans(next);
    toast.success(`DCA plan saved for ${plan.symbol}.`);
  }

  function toggle(id: string) {
    const next = plans.map((p) => (p.id === id ? { ...p, active: !p.active } : p));
    setPlans(next); savePlans(next);
  }
  function remove(id: string) {
    const next = plans.filter((p) => p.id !== id);
    setPlans(next); savePlans(next);
    toast.info("DCA plan removed.");
  }

  const price = (s: string) => tickers.find((t) => t.symbol === s)?.price ?? 0;

  return (
    <AppShell title="DCA tracker" tickers={tickers} error={error}>
      <div className="space-y-5">
        <FadeIn>
          <section className="card p-5">
            <div className="flex flex-wrap items-start gap-3">
              <div>
                <p className="text-xs text-muted">Automate discipline (local plan tracker)</p>
                <h2 className="mt-1 text-lg font-semibold">Dollar-cost averaging plans</h2>
                <p className="mt-2 max-w-2xl text-sm text-muted">Plans are saved locally in this browser for demo use. Projections are illustrative scenarios based on current prices and simple annualized assumptions — not financial advice or guaranteed returns.</p>
              </div>
              <div className="ml-auto rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs text-muted">Stored locally</div>
            </div>
          </section>
        </FadeIn>

        <div className="grid gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          <FadeIn delay={0.03}>
            <section className="card p-5">
              <h3 className="font-semibold">Create a plan</h3>
              <form onSubmit={addPlan} className="mt-4 space-y-3">
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-muted">Asset</span>
                  <select value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })} className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2">
                    {symbols.filter((s) => s !== "USDT").map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-muted">Amount per buy (USD/USDT)</span>
                  <input type="number" min="1" step="1" value={form.amountUsd} onChange={(e) => setForm({ ...form, amountUsd: Number(e.target.value) })} className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs text-muted">Every (days)</span>
                    <input type="number" min="1" step="1" value={form.everyDays} onChange={(e) => setForm({ ...form, everyDays: Number(e.target.value) })} className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2" />
                  </label>
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs text-muted">Duration (months)</span>
                    <input type="number" min="1" step="1" value={form.months} onChange={(e) => setForm({ ...form, months: Number(e.target.value) })} className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2" />
                  </label>
                </div>
                <button type="submit" className="w-full rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink">Save DCA plan</button>
              </form>
            </section>
          </FadeIn>

          <div className="space-y-4">
            {plans.length === 0 ? (
              <FadeIn delay={0.05}>
                <section className="card p-8 text-center">
                  <h3 className="font-semibold">No DCA plans yet</h3>
                  <p className="mt-2 text-sm text-muted">Create a plan to track recurring buys and see projected value scenarios.</p>
                </section>
              </FadeIn>
            ) : plans.map((plan, i) => {
              const p = price(plan.symbol);
              const stats = project(plan, p || 1);
              const currentValue = stats.unitsNow * (p || 0);
              return (
                <FadeIn key={plan.id} delay={0.04 + i * 0.03}>
                  <section className="card p-5">
                    <div className="flex flex-wrap items-start gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-lg font-semibold">{plan.symbol} DCA</h3>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${plan.active ? "bg-[rgba(16,185,129,.14)] text-accent" : "bg-surface-2 text-muted"}`}>{plan.active ? "Active" : "Paused"}</span>
                        </div>
                        <p className="mt-1 text-sm text-muted">{money(plan.amountUsd)} every {plan.everyDays} day{plan.everyDays === 1 ? "" : "s"} for {plan.months} month{plan.months === 1 ? "" : "s"}</p>
                      </div>
                      <div className="ml-auto flex gap-2">
                        <button onClick={() => toggle(plan.id)} className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs">{plan.active ? "Pause" : "Resume"}</button>
                        <button onClick={() => remove(plan.id)} className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs text-down">Remove</button>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-xl bg-surface-2 p-3"><p className="text-xs text-muted">Current price</p><p className="num mt-1 font-semibold">{p ? money(p) : "Unavailable"}</p></div>
                      <div className="rounded-xl bg-surface-2 p-3"><p className="text-xs text-muted">Planned buys</p><p className="num mt-1 font-semibold">{stats.purchases}</p></div>
                      <div className="rounded-xl bg-surface-2 p-3"><p className="text-xs text-muted">Total invested</p><p className="num mt-1 font-semibold">{money(stats.totalInvested)}</p></div>
                      <div className="rounded-xl bg-surface-2 p-3"><p className="text-xs text-muted">Units at current price</p><p className="num mt-1 font-semibold">{stats.unitsNow.toLocaleString("en-US", { maximumFractionDigits: 6 })} {plan.symbol}</p></div>
                    </div>

                    <div className="mt-4">
                      <p className="mb-2 text-xs font-medium text-muted">Projected value scenarios (illustrative)</p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {stats.scenarios.map((s) => (
                          <div key={s.annual} className="rounded-xl border border-line p-3">
                            <p className="text-xs text-muted">{s.annual === 0 ? "Flat" : `${Math.round(s.annual * 100)}% annual`} scenario</p>
                            <p className="num mt-1 font-semibold">{money(s.value)}</p>
                            <p className={`num mt-1 text-xs ${s.pnl >= 0 ? "text-up" : "text-down"}`}>{s.pnl >= 0 ? "+" : ""}{money(s.pnl)} ({pct(stats.totalInvested ? (s.pnl / stats.totalInvested) * 100 : 0)})</p>
                          </div>
                        ))}
                      </div>
                      <p className="mt-3 text-xs text-muted">Current-value snapshot: {p ? money(currentValue) : "price unavailable"} if bought at today&apos;s price. Scenarios compound from purchase dates and are rough planning aids only.</p>
                    </div>
                  </section>
                </FadeIn>
              );
            })}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
