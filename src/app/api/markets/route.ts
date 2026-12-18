import { getMarketSnapshot } from "@/lib/market-price";

export async function GET() {
  try {
    const { tickers, source } = await getMarketSnapshot();
    return Response.json(tickers, {
      headers: {
        "Cache-Control": "public, s-maxage=5, stale-while-revalidate=30",
        "X-Market-Price-Source": source,
      },
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Market data unavailable" }, { status: 503 });
  }
}
