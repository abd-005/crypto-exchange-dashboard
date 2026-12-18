"use client";
import Link from "next/link";
import { colorFor, type Holding } from "@/lib/holdings";
import { pct, type Ticker } from "@/lib/markets";
import { useDisplay } from "./DisplayProvider";

type Props = {
  state: "loading" | "signed-out" | "ready" | "error";
  holdings: Holding[];
  tickers: Ticker[];
  hidden: boolean;
  onToggle: () => void;
};

const button = "rounded-full bg-black/30 px-4 py-2 text-sm font-bold";

export default function Portfolio({ state, holdings, tickers, hidden, onToggle }: Props) {
  const { money: formatMoney } = useDisplay();
  const find = (s: string) => tickers.find((t) => t.symbol === s);
  const price = (s: string) => (s === "USDT" ? 1 : (find(s)?.price ?? 0));
  const assets = holdings
    .map((h) => {
      const value = price(h.symbol) * h.qty;
      const change = find(h.symbol)?.change ?? 0; // USDT has no ticker and does not move
      return { ...h, value, previous: value / (1 + change / 100) };
    })
    .sort((a, b) => b.value - a.value);
  const priced = tickers.length > 0;
  const total = assets.reduce((s, a) => s + a.value, 0);
  const previous = assets.reduce((s, a) => s + a.previous, 0);
  const delta = previous ? ((total - previous) / previous) * 100 : 0;
  const btc = price("BTC");
  const money = (n: number) => (!priced ? "—" : hidden ? "••••••" : formatMoney(n));

  const head = (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm text-white/85">Net worth <span className="ml-1 rounded border border-white/40 px-1.5 py-0.5 text-xs">Test money</span></h2>
      {state === "ready" && <button onClick={onToggle} aria-pressed={hidden} className="text-xs text-white/85 hover:text-white">{hidden ? "Show" : "Hide"} balances</button>}
    </div>
  );

  if (state !== "ready") {
    return (
      <section className="hero rounded-[24px] p-6 text-white">
        {head}
        <p className="mt-4 text-lg font-bold">
          {state === "loading" ? "Loading…" : state === "error" ? "Could not load your wallets. Refresh the page." : "Sign in to see your portfolio"}
        </p>
        {state === "signed-out" && <Link href="/login" className={`${button} mt-4 inline-block`}>Sign in</Link>}
      </section>
    );
  }

  return (
    <section className="hero rounded-[24px] p-6 text-white">
      {head}
      <p className="num mt-2 text-3xl font-bold">{money(total)}</p>
      {assets.length > 0 && (
        <p className="mt-1 flex flex-wrap items-center gap-2">
          <span className="num inline-block rounded-full bg-black/25 px-3 py-0.5 text-sm">{priced ? `${pct(delta)} (24h)` : "Loading…"}</span>
          {btc > 0 && <span className="num text-sm text-white/85">{hidden ? "••••" : `≈ ${(total / btc).toFixed(6)} BTC`}</span>}
        </p>
      )}
      {assets.length === 0 ? (
        <p className="mt-3 text-sm text-white/90">Your wallets are empty. Claim free test USDT to start trading.</p>
      ) : (
        <>
          <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-black/25 p-0.5">
            {assets.map((a) => (
              <div key={a.symbol} title={`${a.symbol} ${total ? ((a.value / total) * 100).toFixed(1) : 0}%`}
                className="transition-[width] duration-500" style={{ width: `${total ? (a.value / total) * 100 : 0}%`, background: colorFor(a.symbol) }} />
            ))}
          </div>
          <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            {assets.map((a) => (
              <li key={a.symbol} className="flex items-center gap-2 rounded-lg bg-black/25 px-3 py-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorFor(a.symbol) }} />
                <span className="font-medium">{a.symbol}</span>
                <span className="num text-xs text-white/85">{priced && total ? `${((a.value / total) * 100).toFixed(1)}%` : ""}</span>
                <span className="num ml-auto">{money(a.value)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/wallets" className={button}>Deposit</Link>
        <Link href="/trade" className={button}>Trade</Link>
        <Link href="/swap" className={button}>Swap</Link>
      </div>
    </section>
  );
}
