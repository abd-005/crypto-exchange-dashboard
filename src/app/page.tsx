"use client";
import Link from "next/link";
import { useState } from "react";
import CoinSpotlight from "@/components/landing/CoinSpotlight";
import DisplayControls from "@/components/DisplayControls";
import { useDisplay } from "@/components/DisplayProvider";
import MarketRibbon from "@/components/MarketRibbon";
import MarketTable from "@/components/MarketTable";
import ThemeToggle from "@/components/ThemeToggle";
import { useMarkets } from "@/lib/useMarkets";

// Only describes what exists today or is clearly marked as planned.
const SECURITY = [
  { title: "Two-factor sign in", body: "An authenticator code will be required before any withdrawal." },
  { title: "Private by default", body: "Database rules will let each person read only their own records." },
  { title: "Every change recorded", body: "Balances will move only through a ledger that cannot be edited." },
];
const FAQ = [
  { q: "Can I trade real money here?", a: "No. This is an early build that shows live market data. Trading and accounts are not open yet." },
  { q: "Where do the prices come from?", a: "Public Binance market data, with CoinGecko as a backup." },
  { q: "Do I need an account?", a: "No. The markets and charts are open to everyone. Sign up free to get test money for trading and swaps." },
];

export default function Home() {
  const { tickers, error } = useMarkets();
  const { compactMoney } = useDisplay();
  const [symbol, setSymbol] = useState("BTC");
  const volume = tickers.reduce((s, t) => s + t.volume, 0);
  const stats = [
    { label: "Coins", value: tickers.length || "—" },
    { label: "24h volume", value: volume ? compactMoney(volume) : "—" },
    { label: "Rising", value: tickers.length ? tickers.filter((t) => t.change > 0).length : "—" },
  ];

  return (
    <div className="land">
      <div className="land-panel">
        <header className="land-head">
          <Link href="/" className="land-logo">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-accent font-bold text-accent-ink">N</span>
            <span className="text-lg font-bold">Nexa</span>
          </Link>
          <nav aria-label="Main" className="ml-auto hidden gap-7 text-sm text-muted md:flex">
            <Link href="/markets" className="hover:text-fg">Markets</Link>
            <a href="#security" className="hover:text-fg">Security</a>
            <a href="#faq" className="hover:text-fg">FAQ</a>
          </nav>
          <div className="ml-auto flex items-center gap-3 md:ml-7">
            <DisplayControls />
            <ThemeToggle />
            <Link href="/dashboard" className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-accent-ink">Open dashboard</Link>
          </div>
        </header>

        <main className="space-y-16 px-5 pb-5">
          <div className="space-y-5">
            <section className="hero land-hero">
              <div className="self-center">
                <h1 className="text-4xl font-bold md:text-6xl">See the whole market before you make a move.</h1>
                <p className="mt-5 max-w-md text-white/85">Pick a coin, watch its live price and check what your money would buy. No sign up.</p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link href="/dashboard" className="rounded-full bg-white px-6 py-3 font-semibold text-[#0F172A]">Try the dashboard</Link>
                  <Link href="/markets" className="rounded-full border border-white/50 px-6 py-3 font-semibold">All markets</Link>
                </div>
              </div>
              <div className="text-fg"><CoinSpotlight ticker={tickers.find((t) => t.symbol === symbol)} /></div>
              <dl className="hero-tab">
                {stats.map((s) => (
                  <div key={s.label} className="flex items-baseline gap-2 whitespace-nowrap">
                    <dt className="text-xs text-muted">{s.label}</dt>
                    <dd className="num text-sm font-bold text-fg">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            {error && <p className="text-sm text-down">Live prices are unavailable right now. Retrying…</p>}
            <MarketRibbon tickers={tickers} selected={symbol} onSelect={setSymbol} />
          </div>

          <MarketTable tickers={tickers.slice(0, 5)} showCategoryChips={false} compact />

          <section id="security">
            <h2 className="text-3xl font-bold">How your money will be protected</h2>
            <p className="mt-2 text-muted">These are planned for accounts and are not live yet.</p>
            <div className="mt-6 grid gap-5 md:grid-cols-3">
              {SECURITY.map((s) => (
                <article key={s.title} className="card p-6">
                  <span className="rounded-full border border-line px-3 py-1 text-xs text-muted">Planned</span>
                  <h3 className="mt-5 font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm text-muted">{s.body}</p>
                </article>
              ))}
            </div>
          </section>

          <section id="faq" className="mx-auto max-w-2xl">
            <h2 className="text-center text-3xl font-bold">Questions</h2>
            <div className="mt-6 space-y-3">
              {FAQ.map((f) => (
                <details key={f.q} className="card px-6 py-4">
                  <summary className="cursor-pointer font-medium">{f.q}</summary>
                  <p className="mt-3 text-sm text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          <footer className="card p-6 text-sm text-muted">
            <p className="font-semibold text-fg">Nexa</p>
            <p className="mt-2 max-w-2xl">Crypto prices can rise and fall sharply. Nothing on this site is financial advice.</p>
          </footer>
        </main>
      </div>
    </div>
  );
}
