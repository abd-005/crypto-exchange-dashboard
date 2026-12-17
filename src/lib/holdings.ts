import type { Wallet } from "./useWallets";

export type Holding = { symbol: string; qty: number };

// Chart colors: the brief's categorical palette first, then a few extra for the remaining coins.
const PALETTE = ["#10B981", "#3B82F6", "#8B5CF6", "#F59E0B", "#06B6D4", "#EC4899", "#F97316", "#84CC16", "#A855F7", "#14B8A6", "#EF4444"];
const ORDER = ["USDT", "BTC", "ETH", "SOL", "BNB", "XRP", "ADA", "DOGE", "AVAX", "LINK", "DOT"];
export const colorFor = (symbol: string) => PALETTE[Math.max(ORDER.indexOf(symbol), 0) % PALETTE.length];

// Every coin the user holds: available plus locked (money held for open orders still belongs to them).
export const toHoldings = (wallets: Wallet[]): Holding[] =>
  wallets.map((w) => ({ symbol: w.symbol, qty: Number(w.available) + Number(w.locked) })).filter((h) => h.qty > 0);
