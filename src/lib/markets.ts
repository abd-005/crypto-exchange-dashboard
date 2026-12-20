export const COINS = [
  { symbol: "BTC", name: "Bitcoin", gecko: "bitcoin" },
  { symbol: "ETH", name: "Ethereum", gecko: "ethereum" },
  { symbol: "BNB", name: "BNB", gecko: "binancecoin" },
  { symbol: "SOL", name: "Solana", gecko: "solana" },
  { symbol: "XRP", name: "XRP", gecko: "ripple" },
  { symbol: "ADA", name: "Cardano", gecko: "cardano" },
  { symbol: "DOGE", name: "Dogecoin", gecko: "dogecoin" },
  { symbol: "AVAX", name: "Avalanche", gecko: "avalanche-2" },
  { symbol: "LINK", name: "Chainlink", gecko: "chainlink" },
  { symbol: "DOT", name: "Polkadot", gecko: "polkadot" },
] as const;

export type Ticker = {
  symbol: string;
  name: string;
  price: number;
  change: number;
  high: number;
  low: number;
  volume: number;
  change1h?: number;
  change7d?: number;
  marketCap?: number;
};
export type Candle = { time: number; open: number; high: number; low: number; close: number };

export const FIATS = ["USD", "EUR", "GBP", "BDT"] as const;
export type Fiat = (typeof FIATS)[number];

// Indicative, static USD->fiat rates for DISPLAY ONLY. Trading and ledgers stay
// denominated in USDT; swap with real money would need a live FX oracle.
export const FIAT_RATES: Record<Fiat, number> = { USD: 1, EUR: 0.92, GBP: 0.79, BDT: 121.5 };

export function formatFiat(n: number, fiat: Fiat = "USD", compactFormat = false) {
  const converted = n * FIAT_RATES[fiat];
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: fiat,
    notation: compactFormat ? "compact" : "standard",
    maximumFractionDigits: compactFormat ? 2 : Math.abs(converted) < 10 ? 4 : 2,
  }).format(converted);
}

export const usd = (n: number, fiat: Fiat = "USD") => formatFiat(n, fiat);
export const compact = (n: number, fiat: Fiat = "USD") => formatFiat(n, fiat, true);
export const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
