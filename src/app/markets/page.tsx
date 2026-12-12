"use client";
import Shell from "@/components/Shell";
import MarketTable from "@/components/MarketTable";
import { useMarkets } from "@/lib/useMarkets";

export default function Markets() {
  const { tickers, error } = useMarkets();
  return (
    <Shell live={tickers.length > 0 && !error}>
      <h1 className="mb-4 text-2xl font-bold">Markets</h1>
      <MarketTable tickers={tickers} />
    </Shell>
  );
}
