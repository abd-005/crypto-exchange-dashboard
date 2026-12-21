"use client";
import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { pct, type Ticker } from "@/lib/markets";
import { useDisplay } from "@/components/DisplayProvider";
import { PriceTick } from "@/components/PriceTick";

export default function TrendingList({ tickers, onSelect }: { tickers: Ticker[]; onSelect: (s: string) => void }) {
  const { money, compactMoney } = useDisplay();
  const parentRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () => [...tickers].sort((a, b) => Math.abs(b.change) * Math.log10(b.volume + 1) - Math.abs(a.change) * Math.log10(a.volume + 1)).slice(0, 10),
    [tickers],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual is intentionally used for list virtualization
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => parentRef.current, estimateSize: () => 52, overscan: 4 });

  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Trending</h2>
        <span className="text-xs text-muted">Momentum by move + volume</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Market data is loading or unavailable. Trending will appear when prices sync.</p>
      ) : (
        <div ref={parentRef} className="max-h-[320px] overflow-auto scroll-thin pr-1">
          <ul className="relative" style={{ height: `${virtual.getTotalSize()}px` }}>
            {virtual.getVirtualItems().map((vi) => {
              const t = rows[vi.index];
              return (
                <li key={t.symbol} className="absolute left-0 top-0 w-full" style={{ transform: `translateY(${vi.start}px)` }}>
                  <button onClick={() => onSelect(t.symbol)} className="pod text-sm">
                    <span className="pod-body">
                      <span className="w-5 text-xs text-muted">{vi.index + 1}</span>
                      <span className="font-semibold">{t.symbol}</span>
                      <span className="text-xs text-muted">{compactMoney(t.volume)}</span>
                      <PriceTick value={t.price} className="num ml-auto">
                        {money(t.price)}
                      </PriceTick>
                      <span className={`num text-xs ${t.change >= 0 ? "text-up" : "text-down"}`}>{pct(t.change)}</span>
                    </span>
                    <span className="pod-btn" aria-hidden="true">↗</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
