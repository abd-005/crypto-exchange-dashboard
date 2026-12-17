"use client";
import { useMemo, useState } from "react";
import Activity from "@/components/Activity";
import AppShell from "@/components/AppShell";
import MarketTable from "@/components/MarketTable";
import Portfolio from "@/components/Portfolio";
import Performance from "@/components/Performance";
import PriceChart from "@/components/PriceChart";
import MarketRibbon from "@/components/MarketRibbon";
import Sentiment from "@/components/Sentiment";
import Watchlist from "@/components/Watchlist";
import { toHoldings } from "@/lib/holdings";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { useOrders } from "@/lib/useOrders";
import { useWallets } from "@/lib/useWallets";

export default function Dashboard() {
  const { tickers, error } = useMarkets();
  const { state, wallets, entries, reload: reloadWallets } = useWallets();
  const { orders, reload: reloadOrders } = useOrders(reloadWallets, state === "ready");
  const holdings = useMemo(() => toHoldings(wallets), [wallets]);
  const [symbol, setSymbol] = useState("BTC");
  const [hidden, setHidden] = useState(false);

  async function cancel(id: string) {
    await supabase()?.rpc("cancel_order", { p_id: id });
    await Promise.all([reloadOrders(), reloadWallets()]);
  }

  return (
    <AppShell title="Dashboard" tickers={tickers} error={error}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-5">
          <Portfolio state={state} holdings={holdings} tickers={tickers} hidden={hidden} onToggle={() => setHidden(!hidden)} />
          {state === "ready" && <Performance hidden={hidden} holdings={holdings} />}
          <MarketRibbon tickers={tickers} selected={symbol} onSelect={setSymbol} />
          <PriceChart symbol={symbol} />
          <MarketTable tickers={tickers} onSelect={setSymbol} />
        </div>
        <aside className="grid content-start gap-5 sm:grid-cols-2 lg:grid-cols-1">
          {state === "ready" && <Activity orders={orders} entries={entries} onCancel={cancel} />}
          <Watchlist tickers={tickers} onSelect={setSymbol} />
          <Sentiment />
        </aside>
      </div>
    </AppShell>
  );
}
