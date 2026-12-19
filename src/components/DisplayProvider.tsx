"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { compact, FIATS, usd, type Fiat } from "@/lib/markets";
import { supabase } from "@/lib/supabase";

export const LAYOUTS = [
  { id: "compact", label: "Compact" },
  { id: "comfortable", label: "Comfortable" },
  { id: "wide", label: "Wide" },
  { id: "focus", label: "Focus" },
] as const;
export type Layout = (typeof LAYOUTS)[number]["id"];

type DisplayContextValue = {
  fiat: Fiat;
  layout: Layout;
  setFiat: (fiat: Fiat) => void;
  setLayout: (layout: Layout) => void;
  money: (amount: number) => string;
  compactMoney: (amount: number) => string;
};

const DisplayContext = createContext<DisplayContextValue | null>(null);

const isFiat = (value?: string | null): value is Fiat => !!value && FIATS.includes(value as Fiat);
const isLayout = (value?: string | null): value is Layout => LAYOUTS.some((l) => l.id === value);

function paintDOM(fiat: Fiat, layout: Layout) {
  const el = document.documentElement;
  el.dataset.fiat = fiat;
  el.dataset.layout = layout;
  el.dataset.sidebar = layout === "compact" || layout === "focus" ? "rail" : "full";
}

// Best-effort: preferences live in localStorage; profile columns are optional.
async function saveProfile(patch: { preferred_fiat?: Fiat; dashboard_layout?: Layout }) {
  const client = supabase();
  if (!client) return;
  const { data } = await client.auth.getUser();
  const userId = data.user?.id;
  if (!userId) return;
  await client.from("profiles").update(patch).eq("id", userId);
}

export function DisplayProvider({ children }: { children: React.ReactNode }) {
  // The bootstrap script in layout.tsx has already applied any saved preference.
  const [fiat, setFiatState] = useState<Fiat>("USD");
  const [layout, setLayoutState] = useState<Layout>("comfortable");

  useEffect(() => {
    const el = document.documentElement;
    const initialFiat: Fiat = isFiat(el.dataset.fiat) ? el.dataset.fiat : "USD";
    const initialLayout: Layout = isLayout(el.dataset.layout) ? el.dataset.layout : "comfortable";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing pre-React bootstrap values
    setFiatState(initialFiat);
    setLayoutState(initialLayout);

    // A signed-in profile wins over localStorage (same columns from 0001, no migration).
    const client = supabase();
    if (!client) return;
    let cancelled = false;
    void client.auth.getUser().then(({ data }) => {
      const userId = data.user?.id;
      if (!userId || cancelled) return;
      void client.from("profiles")
        .select("preferred_fiat, dashboard_layout")
        .eq("id", userId)
        .maybeSingle()
        .then(({ data: profile }) => {
          if (cancelled || !profile) return;
          const nextFiat: Fiat = isFiat(profile.preferred_fiat) ? profile.preferred_fiat : initialFiat;
          const nextLayout: Layout = isLayout(profile.dashboard_layout) ? profile.dashboard_layout : initialLayout;
          setFiatState(nextFiat);
          setLayoutState(nextLayout);
          paintDOM(nextFiat, nextLayout);
          try {
            localStorage.setItem("fiat", nextFiat);
            localStorage.setItem("layout", nextLayout);
          } catch {}
        });
    });
    return () => { cancelled = true; };
  }, []);

  const setFiat = useCallback((next: Fiat) => {
    setFiatState(next);
    paintDOM(next, document.documentElement.dataset.layout as Layout ?? "comfortable");
    try { localStorage.setItem("fiat", next); } catch {}
    void saveProfile({ preferred_fiat: next });
  }, []);

  const setLayout = useCallback((next: Layout) => {
    setLayoutState(next);
    paintDOM(document.documentElement.dataset.fiat as Fiat ?? "USD", next);
    try { localStorage.setItem("layout", next); } catch {}
    void saveProfile({ dashboard_layout: next });
  }, []);

  const money = useCallback((amount: number) => usd(amount, fiat), [fiat]);
  const compactMoney = useCallback((amount: number) => compact(amount, fiat), [fiat]);
  const value = useMemo(
    () => ({ fiat, layout, setFiat, setLayout, money, compactMoney }),
    [fiat, layout, setFiat, setLayout, money, compactMoney],
  );

  return <DisplayContext.Provider value={value}>{children}</DisplayContext.Provider>;
}

export function useDisplay() {
  const context = useContext(DisplayContext);
  if (!context) throw new Error("useDisplay must be used inside DisplayProvider");
  return context;
}
