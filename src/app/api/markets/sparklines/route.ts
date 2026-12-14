import { COINS } from "@/lib/markets";

// Last 24 hourly closing prices for every listed coin, in one request from the browser.
export async function GET() {
  const entries = await Promise.all(
    COINS.map(async ({ symbol }) => {
      try {
        const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${symbol}USDT&interval=1h&limit=24`, { next: { revalidate: 60 } });
        if (!res.ok) throw new Error(`binance ${res.status}`);
        const rows: [number, string, string, string, string][] = await res.json();
        return [symbol, rows.map((r) => +r[4])] as const;
      } catch (error) {
        console.error(symbol, error);
        return [symbol, []] as const;
      }
    }),
  );
  return Response.json(Object.fromEntries(entries));
}
