import { COINS } from "@/lib/markets";

// Order book for one coin. Only coins from our own list are allowed, so nobody can send other symbols to Binance.
export async function GET(request: Request) {
  const symbol = new URL(request.url).searchParams.get("symbol") ?? "";
  if (!COINS.some((c) => c.symbol === symbol)) return Response.json({ error: "Unknown symbol" }, { status: 400 });
  try {
    const res = await fetch(`https://data-api.binance.vision/api/v3/depth?symbol=${symbol}USDT&limit=10`, { next: { revalidate: 2 } });
    if (!res.ok) throw new Error(`binance ${res.status}`);
    const book: { bids: string[][]; asks: string[][] } = await res.json();
    const rows = (side: string[][]) => side.map(([price, qty]) => ({ price: +price, qty: +qty }));
    return Response.json({ bids: rows(book.bids), asks: rows(book.asks) });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Order book unavailable" }, { status: 503 });
  }
}
