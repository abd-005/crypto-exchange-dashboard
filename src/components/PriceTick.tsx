"use client";
import { useEffect, useRef, useState } from "react";

type Direction = "up" | "down" | null;

export function usePriceTick(value: number | null | undefined) {
  const prev = useRef<number | null>(null);
  const [dir, setDir] = useState<Direction>(null);

  useEffect(() => {
    if (value == null || !Number.isFinite(value)) return;
    const last = prev.current;
    prev.current = value;
    if (last == null || value === last) return;
    const id = window.setTimeout(() => setDir(null), 700);
    // schedule state change outside of the synchronous render path
    queueMicrotask(() => setDir(value > last ? "up" : "down"));
    return () => clearTimeout(id);
  }, [value]);

  return dir;
}

export function PriceTick({ value, children, className = "" }: { value: number | null | undefined; children: React.ReactNode; className?: string }) {
  const dir = usePriceTick(value);
  const flash = dir === "up" ? "text-up" : dir === "down" ? "text-down" : "";
  const glow = dir === "up" ? "drop-shadow-[0_0_10px_rgba(0,230,118,.35)]" : dir === "down" ? "drop-shadow-[0_0_10px_rgba(255,82,82,.35)]" : "";
  return <span className={`transition-colors duration-300 ${flash} ${glow} ${className}`}>{children}</span>;
}
