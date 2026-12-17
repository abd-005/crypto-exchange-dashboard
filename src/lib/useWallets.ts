"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Wallet = { symbol: string; available: string; locked: string; depositAddress: string | null };
export type Entry = { id: number; type: string; symbol: string; amount: number; at: string; refId: string | null };

type AssetRef = { assets: { symbol: string } };

export function useWallets(ledgerLimit = 200) {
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
      client
        .from("wallets")
        .select("available:available_balance::text, locked:locked_balance::text, deposit_address, assets(symbol)")
        .eq("wallet_type", "spot")
        .order("asset_id"),
      client
        .from("ledger_entries")
        .select("id, entry_type, delta_available, created_at, ref_id, wallets(assets(symbol))")
        .order("id", { ascending: false })
        .limit(ledgerLimit),
    ]);
    if (w.error || l.error) return setState("error");
    setWallets(
      (w.data as unknown as (Omit<Wallet, "symbol" | "depositAddress"> & AssetRef & { deposit_address: string | null })[]).map((r) => ({
        symbol: r.assets.symbol,
        available: r.available,
        locked: r.locked,
        depositAddress: r.deposit_address,
      })),
    );
    setEntries(
      (l.data as unknown as { id: number; entry_type: string; delta_available: number; created_at: string; ref_id: string | null; wallets: AssetRef }[])
        .map((r) => ({ id: r.id, type: r.entry_type, symbol: r.wallets.assets.symbol, amount: r.delta_available, at: r.created_at, refId: r.ref_id })),
    );
    setState("ready");
  }, [ledgerLimit]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request returns
    reload();
  }, [reload]);

  useEffect(() => {
    const client = supabase();
    if (!client) return;
    let channel: ReturnType<typeof client.channel> | null = null;
    client.auth.getSession().then(({ data }) => {
      const uid = data.session?.user.id;
      if (!uid) return;
      // Realtime refreshes balances/ledger when DB changes (fills, swaps, faucet).
      channel = client.channel(`wallets-${uid}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "wallets", filter: `user_id=eq.${uid}` }, () => { void reload(); })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "ledger_entries", filter: `user_id=eq.${uid}` }, () => { void reload(); })
        .subscribe();
    });
    return () => { if (channel) void client.removeChannel(channel); };
  }, [reload]);

  return { state, wallets, entries, reload };
}
