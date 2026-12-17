"use client";
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type PnlRow = { symbol: string; units: number; avg_cost: number; cost_basis: number; realized_pnl: number; fees_paid: number };

// Cost basis and realized PnL are worked out inside the database (portfolio_pnl), not in the browser.
export function usePnl(enabled: boolean) {
  const [rows, setRows] = useState<PnlRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const client = supabase();
    if (!enabled || !client) return;
    let active = true;
    client.rpc("portfolio_pnl").then(({ data, error }) => {
      if (!active) return;
      if (error) setFailed(true);
      else setRows(data as PnlRow[]);
    });
    return () => { active = false; };
  }, [enabled]);

  return { rows, failed };
}
