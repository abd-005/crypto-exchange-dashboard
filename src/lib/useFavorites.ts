"use client";
import { useMemo, useSyncExternalStore } from "react";

// One shared list: the table and the watchlist stay in sync.
const read = () => { try { return localStorage.getItem("favs") ?? "[]"; } catch { return "[]"; } };
const subscribe = (notify: () => void) => {
  window.addEventListener("favs", notify);
  return () => window.removeEventListener("favs", notify);
};

export function useFavorites() {
  const raw = useSyncExternalStore(subscribe, read, () => "[]");
  const favs = useMemo<string[]>(() => { try { return JSON.parse(raw); } catch { return []; } }, [raw]);
  const toggle = (s: string) => {
    const next = favs.includes(s) ? favs.filter((x) => x !== s) : [...favs, s];
    try { localStorage.setItem("favs", JSON.stringify(next)); } catch {}
    window.dispatchEvent(new Event("favs"));
  };
  return { favs, toggle };
}
