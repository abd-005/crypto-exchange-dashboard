import type { NextRequest } from "next/server";
import { COINS } from "@/lib/markets";

const INTERVALS = ["15m", "1h", "4h", "1d"];

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol") ?? "BTC";
  const interval = req.nextUrl.searchParams.get("interval") ?? "1h";
  if (!COINS.some((c) => c.symbol === symbol) || !INTERVALS.includes(interval)) {
    return Response.json({ error: "Invalid symbol or interval" }, { status: 400 });
  }
  try {
    const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${symbol}USDT&interval=${interval}&limit=200`, { next: { revalidate: 15 } });
    if (!res.ok) throw new Error(`binance ${res.status}`);
    const rows: [number, string, string, string, string][] = await res.json();
    return Response.json(rows.map((r) => ({ time: r[0] / 1000, open: +r[1], high: +r[2], low: +r[3], close: +r[4] })));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Chart data unavailable" }, { status: 503 });
  }
}
