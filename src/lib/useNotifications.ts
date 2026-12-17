"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Notice = {
  id: string; kind: "order_filled" | "price_alert" | "system";
  title: string; body: string; read: boolean; created_at: string;
};

export function useNotifications(enabled = true) {
  const [notices, setNotices] = useState<Notice[]>([]);

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return;
    const { data: auth } = await client.auth.getSession();
    if (!auth.session) { setNotices([]); return; }
    const { data } = await client.from("notifications")
      .select("id, kind, title, body, read, created_at")
      .order("created_at", { ascending: false }).limit(20);
    if (data) setNotices(data as Notice[]);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const client = supabase();
    if (!client) return;
    let channel: ReturnType<typeof client.channel> | null = null;
    let active = true;
    void (async () => {
      const { data } = await client.auth.getSession();
      const uid = data.session?.user.id;
      if (!active) return;
      if (!uid) { setNotices([]); return; }
      await reload();
      channel = client.channel(`notices-${uid}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, () => { void reload(); })
        .subscribe();
    })();
    return () => { active = false; if (channel) void client.removeChannel(channel); };
  }, [enabled, reload]);

  const markRead = useCallback(async (ids: string[]) => {
    const client = supabase();
    if (!client || ids.length === 0) return;
    await client.from("notifications").update({ read: true }).in("id", ids);
    setNotices((prev) => prev.map((n) => ids.includes(n.id) ? { ...n, read: true } : n));
  }, []);

  const unread = notices.filter((n) => !n.read).length;
  return { notices, unread, reload, markRead };
}
