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

export type Ticker = { symbol: string; name: string; price: number; change: number; high: number; low: number; volume: number };
export type Candle = { time: number; open: number; high: number; low: number; close: number };

export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 4 : 2 });
export const compact = (n: number) =>
  "$" + Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);
export const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
