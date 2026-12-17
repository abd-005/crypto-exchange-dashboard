"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Wallet = { symbol: string; available: string; locked: string };
export type Entry = { id: number; type: string; symbol: string; amount: number; at: string };

type AssetRef = { assets: { symbol: string } };

export function useWallets() {
  const [state, setState] = useState<"loading" | "signed-out" | "ready" | "error">("loading");
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return setState("signed-out");
    const { data: auth } = await client.auth.getSession();
    if (!auth.session) return setState("signed-out");
    // Balances come back as text so no decimals are lost. Row Level Security limits rows to this user.
    const [w, l] = await Promise.all([
      client.from("wallets").select("available:available_balance::text, locked:locked_balance::text, assets(symbol)").eq("wallet_type", "spot").order("asset_id"),
      client.from("ledger_entries").select("id, entry_type, delta_available, created_at, wallets(assets(symbol))").order("id", { ascending: false }).limit(20),
    ]);
    if (w.error || l.error) return setState("error");
    setWallets((w.data as unknown as (Omit<Wallet, "symbol"> & AssetRef)[]).map((r) => ({ symbol: r.assets.symbol, available: r.available, locked: r.locked })));
    setEntries((l.data as unknown as { id: number; entry_type: string; delta_available: number; created_at: string; wallets: AssetRef }[])
      .map((r) => ({ id: r.id, type: r.entry_type, symbol: r.wallets.assets.symbol, amount: r.delta_available, at: r.created_at }))
      .filter((e) => e.amount !== 0).slice(0, 10));
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request returns
    reload();
  }, [reload]);

  return { state, wallets, entries, reload };
}
