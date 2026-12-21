"use client";
import { colorFor, type Holding } from "@/lib/holdings";
import { useDisplay } from "@/components/DisplayProvider";

type Slice = { symbol: string; value: number; color: string; pct: number };

export default function AllocationDonut({ holdings, prices }: { holdings: Holding[]; prices: Record<string, number> }) {
  const { money } = useDisplay();
  const slices: Slice[] = holdings
    .map((h) => {
      const price = h.symbol === "USDT" ? 1 : (prices[h.symbol] ?? 0);
      return { symbol: h.symbol, value: h.qty * price, color: colorFor(h.symbol), pct: 0 };
    })
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  for (const s of slices) s.pct = total ? (s.value / total) * 100 : 0;

  const stops = slices.map((s, i) => {
    const start = slices.slice(0, i).reduce((sum, item) => sum + item.pct, 0);
    const end = start + s.pct;
    return `${s.color} ${start}% ${end}%`;
  });
  const gradient = stops.length ? `conic-gradient(${stops.join(", ")})` : "conic-gradient(var(--surface-2) 0% 100%)";

  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Allocation</h2>
        <span className="text-xs text-muted">By current value</span>
      </div>
      {slices.length === 0 || total === 0 ? (
        <p className="grid h-44 place-items-center text-sm text-muted">No holdings to visualize yet.</p>
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="relative h-44 w-44 shrink-0 rounded-full" style={{ background: gradient }} role="img" aria-label="Portfolio allocation donut chart">
            <div className="absolute inset-[22%] grid place-items-center rounded-full bg-surface text-center">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted">Total</p>
                <p className="num text-sm font-bold">{money(total)}</p>
              </div>
            </div>
          </div>
          <ul className="w-full space-y-2 text-sm">
            {slices.slice(0, 6).map((s) => (
              <li key={s.symbol} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                <span className="font-medium">{s.symbol}</span>
                <span className="ml-auto num text-muted">{s.pct.toFixed(1)}%</span>
                <span className="num w-24 text-right">{money(s.value)}</span>
              </li>
            ))}
            {slices.length > 6 && <li className="text-xs text-muted">+{slices.length - 6} more</li>}
          </ul>
        </div>
      )}
    </section>
  );
}
