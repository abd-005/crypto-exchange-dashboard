"use client";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import MarketTable from "@/components/MarketTable";
import Portfolio from "@/components/Portfolio";
import PriceChart from "@/components/PriceChart";
import MarketRibbon from "@/components/MarketRibbon";
import Sentiment from "@/components/Sentiment";
import Watchlist from "@/components/Watchlist";
import { useMarkets } from "@/lib/useMarkets";

export default function Dashboard() {
  const { tickers, error } = useMarkets();
  const [symbol, setSymbol] = useState("BTC");
  return (
    <AppShell title="Dashboard" live={tickers.length > 0 && !error}>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <Portfolio tickers={tickers} />
          <MarketRibbon tickers={tickers} selected={symbol} onSelect={setSymbol} />
          <PriceChart symbol={symbol} />
          <MarketTable tickers={tickers} onSelect={setSymbol} />
        </div>
        <aside className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <Watchlist tickers={tickers} onSelect={setSymbol} />
          <Sentiment />
        </aside>
      </div>
    </AppShell>
  );
}
