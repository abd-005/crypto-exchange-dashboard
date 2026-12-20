import { COINS } from "@/lib/markets";

// Recent trades for one coin. Symbol is validated against our own list.
export async function GET(request: Request) {
  const symbol = new URL(request.url).searchParams.get("symbol") ?? "";
  if (!COINS.some((c) => c.symbol === symbol)) {
    return Response.json({ error: "Unknown symbol" }, { status: 400 });
  }
  try {
    const res = await fetch(
      `https://data-api.binance.vision/api/v3/trades?symbol=${symbol}USDT&limit=20`,
      { next: { revalidate: 2 } },
    );
    if (!res.ok) throw new Error(`binance ${res.status}`);
    const rows: { price: string; qty: string; isBuyerMaker: boolean; time: number }[] = await res.json();
    const trades = rows.map((t) => ({
      price: +t.price,
      qty: +t.qty,
      isBuyerMaker: t.isBuyerMaker,
      time: t.time,
    }));
    return Response.json({ trades });
  } catch (error) {
    console.error(error);
    return Response.json({ trades: [], error: "Trades unavailable" });
  }
}
