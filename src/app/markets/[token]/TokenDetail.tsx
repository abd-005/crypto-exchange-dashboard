"use client";

import Link from "next/link";
import { useMemo } from "react";
import AppShell from "@/components/AppShell";
import Sparkline from "@/components/Sparkline";
import { useDisplay } from "@/components/DisplayProvider";
import { COINS, pct } from "@/lib/markets";
import { useMarkets } from "@/lib/useMarkets";
import { useSparklines } from "@/lib/useSparklines";

export default function TokenDetail({ token }: { token: string }) {
  const { tickers, error } = useMarkets();
  const sparks = useSparklines();
  const { money, compactMoney } = useDisplay();

  const symbol = token.toUpperCase();
  const coin = COINS.find((c) => c.symbol.toLowerCase() === token.toLowerCase());
  const ticker = useMemo(() => tickers.find((t) => t.symbol === symbol), [tickers, symbol]);
  const spark = sparks[symbol];

  return (
    <AppShell title={coin ? `${coin.name} (${coin.symbol})` : "Token details"} tickers={tickers} error={error}>
      {!coin ? (
        <section className="card p-6">
          <h2 className="text-lg font-semibold">Unknown token</h2>
          <p className="mt-2 text-sm text-muted">This token is not in the supported market list.</p>
          <Link href="/markets" className="mt-4 inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink">
            Back to markets
          </Link>
        </section>
      ) : (
        <div className="space-y-5">
          <section className="card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-sm text-muted">Token</p>
                <h2 className="mt-1 text-2xl font-bold">{coin.name}</h2>
                <p className="mt-1 text-sm text-muted">{coin.symbol}/USDT</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/trade/${coin.symbol}USDT`} className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink">
                  Trade {coin.symbol}
                </Link>
                <Link href="/markets" className="rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-semibold">
                  All markets
                </Link>
              </div>
            </div>

            {!ticker ? (
              <p className="mt-6 text-sm text-muted">{error ? "Market data is unavailable right now." : "Loading token data…"}</p>
            ) : (
              <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-line bg-surface-2 p-4">
                  <p className="text-xs text-muted">Price</p>
                  <p className="num mt-2 text-xl font-bold">{money(ticker.price)}</p>
                </div>
                <div className="rounded-2xl border border-line bg-surface-2 p-4">
                  <p className="text-xs text-muted">24h change</p>
                  <p className={`num mt-2 text-xl font-bold ${ticker.change >= 0 ? "text-up" : "text-down"}`}>{pct(ticker.change)}</p>
                </div>
                <div className="rounded-2xl border border-line bg-surface-2 p-4">
                  <p className="text-xs text-muted">Market cap</p>
                  <p className="num mt-2 text-xl font-bold">
                    {typeof ticker.marketCap === "number" && Number.isFinite(ticker.marketCap) ? compactMoney(ticker.marketCap) : "—"}
                  </p>
                  {typeof ticker.marketCap !== "number" && <p className="mt-1 text-xs text-muted">Not available from current feed.</p>}
                </div>
                <div className="rounded-2xl border border-line bg-surface-2 p-4">
                  <p className="text-xs text-muted">24h volume</p>
                  <p className="num mt-2 text-xl font-bold">{compactMoney(ticker.volume)}</p>
                </div>
              </div>
            )}
          </section>

          <section className="card p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">24h price trend</h3>
                <p className="mt-1 text-sm text-muted">Hourly closes from the public market feed.</p>
              </div>
              {ticker && (
                <p className={`num text-sm font-medium ${ticker.change >= 0 ? "text-up" : "text-down"}`}>
                  {ticker.change >= 0 ? "Up" : "Down"} {pct(ticker.change)}
                </p>
              )}
            </div>
            <div className="mt-5 rounded-2xl border border-line bg-surface-2 p-4">
              {spark && spark.length > 1 ? (
                <div className="h-28">
                  <Sparkline values={spark} className="h-28 w-full" />
                </div>
              ) : (
                <p className="text-sm text-muted">{error ? "Sparkline unavailable." : "Loading sparkline…"}</p>
              )}
            </div>
            <div className="mt-4 grid gap-3 text-sm text-muted sm:grid-cols-3">
              <p><span className="text-fg">High (24h):</span> <span className="num">{ticker ? money(ticker.high) : "—"}</span></p>
              <p><span className="text-fg">Low (24h):</span> <span className="num">{ticker ? money(ticker.low) : "—"}</span></p>
              <p><span className="text-fg">1h change:</span> <span className="num">{ticker && typeof ticker.change1h === "number" ? pct(ticker.change1h) : "—"}</span></p>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
