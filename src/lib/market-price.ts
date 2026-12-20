import { COINS, type Ticker } from "./markets";

// Single source of truth for public USD prices: Binance first, CoinGecko fallback.
// Fresh data is reused for 5 seconds across route handlers in the same process;
// each upstream fetch is also cached by Next for 5 seconds.
const TTL_MS = 5_000;
type MarketSnapshot = { tickers: Ticker[]; source: "binance" | "coingecko"; at: number };

let snapshot: MarketSnapshot | null = null;

type CoinGeckoMarket = {
  id: string;
  current_price: number;
  price_change_percentage_24h: number;
  high_24h: number;
  low_24h: number;
  total_volume: number;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  market_cap?: number | null;
};

async function fetchCoinGeckoMarkets(): Promise<CoinGeckoMarket[]> {
  const ids = COINS.map((c) => c.gecko).join(",");
  const res = await fetch(
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&price_change_percentage=1h,7d`,
    { next: { revalidate: 60 } },
  );
  if (!res.ok) throw new Error(`coingecko ${res.status}`);
  return res.json();
}

function mergeEnrichment(tickers: Ticker[], rows: CoinGeckoMarket[]): Ticker[] {
  return tickers.map((ticker) => {
    const coin = COINS.find((c) => c.symbol === ticker.symbol);
    const row = coin ? rows.find((r) => r.id === coin.gecko) : undefined;
    if (!row) return ticker;
    return {
      ...ticker,
      change1h: typeof row.price_change_percentage_1h_in_currency === "number" ? row.price_change_percentage_1h_in_currency : undefined,
      change7d: typeof row.price_change_percentage_7d_in_currency === "number" ? row.price_change_percentage_7d_in_currency : undefined,
      marketCap: typeof row.market_cap === "number" ? row.market_cap : undefined,
    };
  });
}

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
  const rows = await fetchCoinGeckoMarkets();
  return COINS.map((c) => {
    const r = rows.find((x) => x.id === c.gecko);
    if (!r) throw new Error(`missing ${c.symbol}`);
    return {
      symbol: c.symbol,
      name: c.name,
      price: r.current_price,
      change: r.price_change_percentage_24h,
      high: r.high_24h,
      low: r.low_24h,
      volume: r.total_volume,
      change1h: typeof r.price_change_percentage_1h_in_currency === "number" ? r.price_change_percentage_1h_in_currency : undefined,
      change7d: typeof r.price_change_percentage_7d_in_currency === "number" ? r.price_change_percentage_7d_in_currency : undefined,
      marketCap: typeof r.market_cap === "number" ? r.market_cap : undefined,
    };
  });
}

export async function getMarketSnapshot(): Promise<MarketSnapshot> {
  if (snapshot && Date.now() - snapshot.at < TTL_MS) return snapshot;

  const sources = [
    { name: "binance" as const, load: fromBinance },
    { name: "coingecko" as const, load: fromCoinGecko },
  ];
  for (const source of sources) {
    try {
      let tickers = await source.load();
      if (source.name === "binance") {
        try {
          const rows = await fetchCoinGeckoMarkets();
          tickers = mergeEnrichment(tickers, rows);
        } catch (error) {
          // Optional enrichment only; keep Binance market snapshot.
          console.error("coingecko enrichment failed", error);
        }
      }
      snapshot = { tickers, source: source.name, at: Date.now() };
      return snapshot;
    } catch (error) {
      console.error(`${source.name} market data failed`, error);
    }
  }
  // Both providers down: serving the last known prices is better than a blank page,
  // but the age is exposed so clients can show a stale indicator.
  if (snapshot) return snapshot;
  throw new Error("Market data unavailable");
}

/** Price in USD for one tracked symbol, or null for an unknown symbol. */
export async function getMarketPrice(symbol: string) {
  const { tickers, source, at } = await getMarketSnapshot();
  if (symbol === "USDT") return { symbol, price: 1, source, at };
  const ticker = tickers.find((t) => t.symbol === symbol.toUpperCase());
  if (!ticker) return null;
  return { symbol: ticker.symbol, price: ticker.price, source, at };
}
