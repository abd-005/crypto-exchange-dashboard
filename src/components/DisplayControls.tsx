"use client";
import { FIATS, type Fiat } from "@/lib/markets";
import { LAYOUTS, useDisplay, type Layout } from "./DisplayProvider";

const selectClass = "min-w-0 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-fg";

function Selects({ stacked = false }: { stacked?: boolean }) {
  const { fiat, layout, setFiat, setLayout } = useDisplay();
  return (
    <div className={stacked ? "grid gap-2" : "flex items-center gap-2"}>
      <label className={`flex items-center gap-2 ${stacked ? "justify-between" : ""}`}>
        <span className="text-xs text-muted">Currency</span>
        <select aria-label="Display currency" value={fiat} onChange={(e) => setFiat(e.target.value as Fiat)} className={selectClass}>
          {FIATS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
      <label className={`flex items-center gap-2 ${stacked ? "justify-between" : ""}`}>
        <span className="text-xs text-muted">Layout</span>
        <select aria-label="Layout preset" value={layout} onChange={(e) => setLayout(e.target.value as Layout)} className={selectClass}>
          {LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </label>
    </div>
  );
}

export default function DisplayControls() {
  return (
    <>
      <span className="hidden lg:inline-flex"><Selects /></span>
      <details className="relative lg:hidden">
        <summary aria-label="Display settings" className="cursor-pointer list-none rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold [&::-webkit-details-marker]:hidden">
          Display
        </summary>
        <div className="absolute right-0 top-full z-30 mt-2 w-56 rounded-2xl border border-line bg-surface p-3 shadow-xl">
          <Selects stacked />
        </div>
      </details>
    </>
  );
}
