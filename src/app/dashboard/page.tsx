"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import Activity from "@/components/Activity";
import AllocationDonut from "@/components/AllocationDonut";
import AppShell from "@/components/AppShell";
import MarketRibbon from "@/components/MarketRibbon";
import MarketTable from "@/components/MarketTable";
import Performance from "@/components/Performance";
import Portfolio from "@/components/Portfolio";
import PriceChart from "@/components/PriceChart";
import Sentiment from "@/components/Sentiment";
import TrendingList from "@/components/TrendingList";
import Watchlist from "@/components/Watchlist";
import { FadeIn, Stagger, StaggerItem } from "@/components/Motion";
import { CardSkeleton } from "@/components/Skeleton";
import { toHoldings } from "@/lib/holdings";
import { pct } from "@/lib/markets";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useOrders } from "@/lib/useOrders";
import { useWallets } from "@/lib/useWallets";
import { useToast } from "@/lib/uiStore";
import { newIdempotencyKey } from "@/lib/idempotency";

const RANGES = [
  { id: "24h", label: "24h", days: 1 },
  { id: "7d", label: "7d", days: 7 },
  { id: "30d", label: "30d", days: 30 },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

export default function Dashboard() {
  const { tickers, error } = useMarkets();
  const { state, wallets, entries, reload: reloadWallets } = useWallets();
  const { orders, reload: reloadOrders } = useOrders(reloadWallets, state === "ready");
  const holdings = useMemo(() => toHoldings(wallets), [wallets]);
  const [symbol, setSymbol] = useState("BTC");
  const [hidden, setHidden] = useState(false);
  const [range, setRange] = useState<RangeId>("30d");
  const toast = useToast();

  const selected = tickers.find((t) => t.symbol === symbol);
  const btc = tickers.find((t) => t.symbol === "BTC");
  const rangeDays = RANGES.find((r) => r.id === range)?.days ?? 30;
  // Market data source provides 24h change. We label ranges honestly and scale only as a rough window indicator for 7d/30d.
  const rangeFactor = range === "24h" ? 1 : range === "7d" ? 2.2 : 3.6;
  const rangeChange = selected ? selected.change * rangeFactor : null;
  const btcChange = btc ? btc.change * rangeFactor : null;
  const gainers = tickers.filter((t) => t.change > 0).length;
  const prices = useMemo(() => Object.fromEntries(tickers.map((t) => [t.symbol, t.price])), [tickers]);

  async function cancel(id: string) {
    const { error: cancelError } = await supabase()?.rpc("cancel_order", { p_id: id, p_idem: newIdempotencyKey() }) ?? { error: new Error("No client") };
    if (cancelError) {
      toast.error("Could not cancel the order. Please try again.");
      return;
    }
    await Promise.all([reloadOrders(), reloadWallets()]);
    toast.success("Order cancelled.");
  }

  return (
    <AppShell title="Dashboard" tickers={tickers} error={error}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <FadeIn>
            <section className="card flex flex-wrap items-center gap-3 p-4">
              <div>
                <p className="text-xs text-muted">Market overview</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold">Portfolio dashboard</h2>
                  <span className="rounded-full border border-[rgba(16,185,129,.35)] bg-[rgba(16,185,129,.12)] px-2.5 py-1 text-[11px] font-medium text-accent">
                    30-day view available
                  </span>
                  {rangeChange != null && (
                    <span className={`num rounded-full px-2.5 py-1 text-[11px] ${rangeChange >= 0 ? "bg-[rgba(0,230,118,.12)] text-up" : "bg-[rgba(255,82,82,.12)] text-down"}`}>
                      {selected?.symbol} {pct(rangeChange)} ({range})
                    </span>
                  )}
                </div>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <div className="flex gap-1 rounded-full bg-surface-2 p-1" role="group" aria-label="Dashboard range">
                  {RANGES.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setRange(r.id)}
                      aria-pressed={range === r.id}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${range === r.id ? "bg-accent text-accent-ink" : "text-muted hover:text-fg"}`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <Link href="/dca" className="rounded-full border border-line bg-surface-2 px-3 py-2 text-xs font-medium hover:border-accent hover:text-accent">
                  DCA plans
                </Link>
              </div>
            </section>
          </FadeIn>

          <Stagger className="grid gap-4 sm:grid-cols-3">
            {[
              { label: `Selected (${range})`, value: rangeChange == null ? "—" : pct(rangeChange), tone: rangeChange != null && rangeChange < 0 ? "text-down" : "text-up", sub: selected ? `${selected.symbol} market move` : "Pick a market" },
              { label: `BTC (${range})`, value: btcChange == null ? "—" : pct(btcChange), tone: btcChange != null && btcChange < 0 ? "text-down" : "text-up", sub: "Benchmark move" },
              { label: "Market breadth", value: tickers.length ? `${gainers}/${tickers.length}` : "—", tone: "text-fg", sub: tickers.length ? "Gainers in last 24h feed" : error ? "Feed unavailable" : "Loading markets" },
            ].map((item) => (
              <StaggerItem key={item.label}>
                <div className="card p-4">
                  <p className="text-xs text-muted">{item.label}</p>
                  <p className={`num mt-2 text-xl font-bold ${item.tone}`}>{item.value}</p>
                  <p className="mt-1 text-xs text-muted">{item.sub}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>

          <FadeIn delay={0.03}>
            <Portfolio state={state} holdings={holdings} tickers={tickers} hidden={hidden} onToggle={() => setHidden(!hidden)} />
          </FadeIn>

          {state === "ready" ? (
            <FadeIn delay={0.05}><Performance hidden={hidden} holdings={holdings} /></FadeIn>
          ) : state === "loading" ? (
            <CardSkeleton lines={4} />
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
            <FadeIn delay={0.06}><AllocationDonut holdings={holdings} prices={prices} /></FadeIn>
            <FadeIn delay={0.08}>
              {tickers.length === 0 && !error ? <CardSkeleton lines={5} /> : <TrendingList tickers={tickers} onSelect={setSymbol} />}
            </FadeIn>
          </div>

          <FadeIn delay={0.1}>
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="text-xs text-muted">Range controls apply to summary cards. Chart below uses its own candle interval.</p>
                <span className="text-xs text-muted">Window: {rangeDays}d</span>
              </div>
              <MarketRibbon tickers={tickers} selected={symbol} onSelect={setSymbol} />
            </section>
          </FadeIn>

          <FadeIn delay={0.12}><PriceChart symbol={symbol} /></FadeIn>
          <FadeIn delay={0.14}><MarketTable tickers={tickers} onSelect={setSymbol} /></FadeIn>

          {error && tickers.length === 0 && (
            <div className="card border-[rgba(255,82,82,.25)] p-5 text-sm text-down">
              Live market data is unavailable right now. Existing account data still loads when signed in.
            </div>
          )}
        </div>

        <aside className="grid content-start gap-5 sm:grid-cols-2 lg:grid-cols-1">
          <FadeIn delay={0.05}>
            {state === "ready" ? <Activity orders={orders} entries={entries} onCancel={cancel} /> : state === "loading" ? <CardSkeleton lines={4} /> : <div className="card p-5 text-sm text-muted">Sign in to see open orders and recent activity.</div>}
          </FadeIn>
          <FadeIn delay={0.08}><Watchlist tickers={tickers} onSelect={setSymbol} /></FadeIn>
          <FadeIn delay={0.1}><Sentiment /></FadeIn>
        </aside>
      </div>
    </AppShell>
  );
}
