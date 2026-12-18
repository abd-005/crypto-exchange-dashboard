import { getMarketPrice } from "@/lib/market-price";

export async function GET(request: Request) {
  const symbol = new URL(request.url).searchParams.get("symbol")?.toUpperCase();
  if (!symbol) return Response.json({ error: "symbol is required" }, { status: 400 });

  try {
    const price = await getMarketPrice(symbol);
    if (!price) return Response.json({ error: "unknown symbol" }, { status: 404 });
    return Response.json(price, {
      headers: {
        "Cache-Control": "public, s-maxage=5, stale-while-revalidate=30",
        "X-Market-Price-Source": price.source,
      },
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Market price unavailable" }, { status: 503 });
  }
}
