"use client";
import { useEffect, useState } from "react";

export function useSparklines() {
  const [data, setData] = useState<Record<string, number[]>>({});
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/markets/sparklines");
        if (res.ok && alive) setData(await res.json());
      } catch {
        // Keep the last lines on screen; the next run tries again.
      }
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return data;
}
