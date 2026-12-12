import { COINS, type Ticker } from "@/lib/markets";

async function fromBinance(): Promise<Ticker[]> {
  const symbols = JSON.stringify(COINS.map((c) => `${c.symbol}USDT`));
  const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(symbols)}`, { next: { revalidate: 5 } });
  if (!res.ok) throw new Error(`binance ${res.status}`);
  const rows: Record<string, string>[] = await res.json();
  return COINS.map((c) => {
    const r = rows.find((x) => x.symbol === `${c.symbol}USDT`);
    if (!r) throw new Error(`missing ${c.symbol}`);
    return { symbol: c.symbol, name: c.name, price: +r.lastPrice, change: +r.priceChangePercent, high: +r.highPrice, low: +r.lowPrice, volume: +r.quoteVolume };
  });
}

async function fromCoinGecko(): Promise<Ticker[]> {
  const ids = COINS.map((c) => c.gecko).join(",");
  const res = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}`, { next: { revalidate: 30 } });
  if (!res.ok) throw new Error(`coingecko ${res.status}`);
  const rows: { id: string; current_price: number; price_change_percentage_24h: number; high_24h: number; low_24h: number; total_volume: number }[] = await res.json();
  return COINS.map((c) => {
    const r = rows.find((x) => x.id === c.gecko);
    if (!r) throw new Error(`missing ${c.symbol}`);
    return { symbol: c.symbol, name: c.name, price: r.current_price, change: r.price_change_percentage_24h, high: r.high_24h, low: r.low_24h, volume: r.total_volume };
  });
}

export async function GET() {
  for (const source of [fromBinance, fromCoinGecko]) {
    try {
      return Response.json(await source());
    } catch (error) {
      console.error(error);
    }
  }
  return Response.json({ error: "Market data unavailable" }, { status: 503 });
}
