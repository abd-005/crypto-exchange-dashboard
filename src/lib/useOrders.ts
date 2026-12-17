"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Order = {
  id: string; symbol: string; side: "buy" | "sell"; order_type: "market" | "limit" | "stop_limit";
  qty: number; limit_price: number | null; stop_price: number | null; triggered: boolean;
  status: "open" | "filled" | "cancelled"; fill_price: number | null; created_at: string;
};

// Loads the user's orders, and every few seconds asks the database to check open orders against the live price.
export function useOrders(onFilled: () => void, enabled = true) {
  const [orders, setOrders] = useState<Order[]>([]);

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return;
    const { data } = await client.from("orders")
      .select("id, symbol, side, order_type, qty, limit_price, stop_price, triggered, status, fill_price, created_at")
      .order("created_at", { ascending: false }).limit(30);
    if (data) setOrders(data as Order[]);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const tick = async () => {
      const client = supabase();
      if (!client) return;
      const { data: filled } = await client.rpc("process_orders");
      if (filled) onFilled();
      await reload();
    };
    tick();
    const id = setInterval(tick, 6000);
    return () => clearInterval(id);
  }, [reload, onFilled, enabled]);

  return { orders, reload };
}
