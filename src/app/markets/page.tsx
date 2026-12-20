"use client";
import AppShell from "@/components/AppShell";
import MarketTable from "@/components/MarketTable";
import { useMarkets } from "@/lib/useMarkets";

export default function Markets() {
  const { tickers, error } = useMarkets();
  return (
    <AppShell title="Markets" tickers={tickers} error={error}>
      <div className="space-y-5">
        <section className="card p-5">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">Market overview</p>
          <h2 className="mt-2 text-2xl font-bold">Find the right market faster.</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Scan live prices, momentum, and volume. Open a token for details or jump straight into the trade screen.
          </p>
        </section>
        <MarketTable tickers={tickers} />
      </div>
    </AppShell>
  );
}
