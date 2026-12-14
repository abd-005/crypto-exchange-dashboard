"use client";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import MarketTable from "@/components/MarketTable";
import Portfolio from "@/components/Portfolio";
import Performance from "@/components/Performance";
import PriceChart from "@/components/PriceChart";
import MarketRibbon from "@/components/MarketRibbon";
import Sentiment from "@/components/Sentiment";
import Watchlist from "@/components/Watchlist";
import { useMarkets } from "@/lib/useMarkets";

export default function Dashboard() {
  const { tickers, error } = useMarkets();
  const [symbol, setSymbol] = useState("BTC");
  const [hidden, setHidden] = useState(false);
  return (
    <AppShell title="Dashboard" tickers={tickers} error={error}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-5">
          <Portfolio tickers={tickers} hidden={hidden} onToggle={() => setHidden(!hidden)} />
          <Performance hidden={hidden} />
          <MarketRibbon tickers={tickers} selected={symbol} onSelect={setSymbol} />
          <PriceChart symbol={symbol} />
          <MarketTable tickers={tickers} onSelect={setSymbol} />
        </div>
        <aside className="grid content-start gap-5 sm:grid-cols-2 lg:grid-cols-1">
          <Watchlist tickers={tickers} onSelect={setSymbol} />
          <Sentiment />
        </aside>
      </div>
    </AppShell>
  );
}
