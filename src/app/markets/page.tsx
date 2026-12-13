"use client";
import AppShell from "@/components/AppShell";
import MarketTable from "@/components/MarketTable";
import { useMarkets } from "@/lib/useMarkets";

export default function Markets() {
  const { tickers, error } = useMarkets();
  return (
    <AppShell title="Markets" live={tickers.length > 0 && !error}>
      <MarketTable tickers={tickers} />
    </AppShell>
  );
}
