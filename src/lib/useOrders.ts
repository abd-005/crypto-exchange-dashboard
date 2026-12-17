"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Order = {
  id: string; symbol: string; side: "buy" | "sell"; order_type: "market" | "limit" | "stop_limit";
  qty: number; limit_price: number | null; stop_price: number | null; triggered: boolean;
  status: "open" | "filled" | "cancelled"; fill_price: number | null; created_at: string;
};

const COLS = "id, symbol, side, order_type, qty, limit_price, stop_price, triggered, status, fill_price, created_at";

// Loads the user's orders. Realtime keeps them fresh; a light poll is fallback when Realtime is unavailable.
export function useOrders(onFilled: () => void, enabled = true) {
  const [orders, setOrders] = useState<Order[]>([]);

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return;
    const { data } = await client.from("orders").select(COLS).order("created_at", { ascending: false }).limit(30);
    if (data) setOrders(data as Order[]);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const client = supabase();
    if (!client) return;
    let channel: ReturnType<typeof client.channel> | null = null;
    let active = true;
    const tick = async () => {
      const { data: filled } = await client.rpc("process_orders");
      if (filled) onFilled();
      if (active) await reload();
    };
    void tick();
    const id = setInterval(tick, 30000); // fallback; Realtime handles normal updates
    client.auth.getSession().then(({ data }) => {
      const uid = data.session?.user.id;
      if (!uid || !active) return;
      channel = client.channel(`orders-${uid}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `user_id=eq.${uid}` }, () => { void reload(); onFilled(); })
        .subscribe();
    });
    return () => { active = false; clearInterval(id); if (channel) void client.removeChannel(channel); };
  }, [reload, onFilled, enabled]);

  return { orders, reload };
}
