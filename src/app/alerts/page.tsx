"use client";
import { useCallback, useEffect, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { COINS } from "@/lib/markets";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";

type Alert = {
  id: string; symbol: string; condition: "above" | "below";
  target_price: string; triggered: boolean; triggered_at: string | null; created_at: string;
};

export default function Alerts() {
  const { tickers, error } = useMarkets();
  const [state, setState] = useState<"loading" | "signed-out" | "ready" | "error">("loading");
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [symbol, setSymbol] = useState("BTC");
  const [condition, setCondition] = useState<"above" | "below">("above");
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return setState("signed-out");
    const { data: auth } = await client.auth.getSession();
    if (!auth.session) return setState("signed-out");
    const { data, error: failed } = await client.from("price_alerts")
      .select("id, symbol, condition, target_price, triggered, triggered_at, created_at")
      .order("created_at", { ascending: false }).limit(50);
    if (failed) return setState("error");
    setAlerts((data ?? []) as Alert[]);
    setState("ready");
  }, []);

  useEffect(() => {
    void (async () => { await reload(); })();
  }, [reload]);

  useEffect(() => {
    const client = supabase();
    if (!client) return;
    let channel: ReturnType<typeof client.channel> | null = null;
    client.auth.getSession().then(({ data }) => {
      const uid = data.session?.user.id;
      if (!uid) return;
      channel = client.channel(`alerts-${uid}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "price_alerts", filter: `user_id=eq.${uid}` }, () => { void reload(); })
        .subscribe();
    });
    return () => { if (channel) void client.removeChannel(channel); };
  }, [reload]);

  const price = tickers.find((t) => t.symbol === symbol)?.price;
  const field = "num w-full rounded-xl border border-line bg-surface-2 px-3 py-2";

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const client = supabase();
    if (!client) { setBusy(false); return; }
    const { data: auth } = await client.auth.getSession();
    const uid = auth.session?.user.id;
    if (!uid) { setMessage("Sign in first."); setBusy(false); return; }
    const { error: failed } = await client.from("price_alerts").insert({ user_id: uid, symbol, condition, target_price: target });
    setMessage(failed ? failed.message : "Alert created.");
    if (!failed) setTarget("");
    await reload();
    setBusy(false);
  }

  async function remove(id: string) {
    const client = supabase();
    if (!client) return;
    const { error: failed } = await client.from("price_alerts").delete().eq("id", id);
    if (failed) setMessage(failed.message);
    await reload();
  }

  return (
    <AppShell title="Price Alerts" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
          <form onSubmit={create} className="card space-y-3 p-5">
            <h2 className="font-bold">New alert</h2>
            <p className="text-sm text-muted">Get notified when a coin crosses your price. Checks run every minute on the server.</p>
            <label className="block text-sm">Coin
              <select aria-label="Coin" value={symbol} onChange={(e) => setSymbol(e.target.value)} className={`mt-1 ${field}`}>
                {COINS.map((c) => <option key={c.symbol} value={c.symbol}>{c.symbol}</option>)}
              </select>
            </label>
            <p className="num text-xs text-muted">Current price: {price ? `${price.toLocaleString("en-US")} USDT` : "—"}</p>
            <label className="block text-sm">Condition
              <select aria-label="Condition" value={condition} onChange={(e) => setCondition(e.target.value as "above" | "below")} className={`mt-1 ${field}`}>
                <option value="above">Price goes above</option>
                <option value="below">Price goes below</option>
              </select>
            </label>
            <label className="block text-sm">Target price (USDT)
              <input aria-label="Target price" required type="number" step="any" min="0" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="0.00" className={`mt-1 ${field}`} />
            </label>
            <button disabled={busy} className="w-full rounded-full bg-accent py-2.5 font-bold text-accent-ink disabled:opacity-60">{busy ? "Saving…" : "Create alert"}</button>
            <output className="block text-sm">{message}</output>
          </form>

          <section className="card overflow-x-auto p-5">
            <h2 className="mb-3 font-bold">Your alerts</h2>
            {alerts.length === 0 ? <p className="text-sm text-muted">No alerts yet. Create one to get notified.</p> : (
              <table className="num w-full text-sm">
                <thead className="text-xs text-muted">
                  <tr><th className="text-left">Coin</th><th className="text-left">Condition</th><th className="text-right">Target</th><th className="text-right">Status</th><th /></tr>
                </thead>
                <tbody>
                  {alerts.map((a) => (
                    <tr key={a.id} className="border-t border-line">
                      <td className="py-2 font-bold">{a.symbol}</td>
                      <td>{a.condition}</td>
                      <td className="text-right">{Number(a.target_price).toLocaleString("en-US")}</td>
                      <td className="text-right">{a.triggered ? <span className="text-up">Triggered</span> : <span className="text-muted">Watching</span>}</td>
                      <td className="text-right"><button onClick={() => remove(a.id)} className="text-xs text-down">Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
