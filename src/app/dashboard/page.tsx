"use client";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import MarketTable from "@/components/MarketTable";
import Portfolio from "@/components/Portfolio";
import PriceChart from "@/components/PriceChart";
import { useMarkets } from "@/lib/useMarkets";

export default function Dashboard() {
  const { tickers, error } = useMarkets();
  const [symbol, setSymbol] = useState("BTC");
  return (
    <AppShell title="Dashboard" live={tickers.length > 0 && !error}>
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Portfolio tickers={tickers} />
        <PriceChart symbol={symbol} />
        <div className="lg:col-span-2"><MarketTable tickers={tickers} onSelect={setSymbol} /></div>
      </div>
    </AppShell>
  );
}
