"use client";
import { useEffect, useState } from "react";
import type { Ticker } from "./markets";

export function useMarkets() {
  const [tickers, setTickers] = useState<Ticker[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/markets");
        if (!res.ok) throw new Error();
        const data: Ticker[] = await res.json();
        if (active) { setTickers(data); setError(false); }
      } catch {
        if (active) setError(true);
      }
    };
    load();
    const id = setInterval(load, 8000);
    return () => { active = false; clearInterval(id); };
  }, []);

  return { tickers, error };
}
