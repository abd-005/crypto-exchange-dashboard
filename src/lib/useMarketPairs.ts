import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { COINS } from "./markets";

export type MarketPair = { base: string; quote: string };

const FALLBACK: MarketPair[] = COINS.map((c) => ({ base: c.symbol, quote: "USDT" }));

export function useMarketPairs() {
  const [pairs, setPairs] = useState<MarketPair[]>(FALLBACK);

  useEffect(() => {
    const client = supabase();
    if (!client) return;
    let active = true;
    void (async () => {
      const { data, error } = await client
        .from("market_pairs")
        .select("base_symbol, quote_symbol, sort_order")
        .eq("is_active", true)
        .order("sort_order");
      if (!active || error || !data?.length) return;
      setPairs(data.map((r: { base_symbol: string; quote_symbol: string }) => ({ base: r.base_symbol, quote: r.quote_symbol })));
    })();
    return () => { active = false; };
  }, []);

  return pairs;
}
