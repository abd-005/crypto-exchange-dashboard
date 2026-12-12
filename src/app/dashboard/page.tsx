"use client";
import { useState } from "react";
import Shell from "@/components/Shell";
import MarketTable from "@/components/MarketTable";
import Portfolio from "@/components/Portfolio";
import PriceChart from "@/components/PriceChart";
import { useMarkets } from "@/lib/useMarkets";

export default function Dashboard() {
  const { tickers, error } = useMarkets();
  const [symbol, setSymbol] = useState("BTC");
  return (
    <Shell live={tickers.length > 0 && !error}>
      <h1 className="mb-4 text-2xl font-bold">Dashboard</h1>
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Portfolio tickers={tickers} />
        <PriceChart symbol={symbol} />
        <div className="lg:col-span-2"><MarketTable tickers={tickers} onSelect={setSymbol} /></div>
      </div>
    </Shell>
  );
}
