"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { FadeIn } from "@/components/Motion";
import { pct } from "@/lib/markets";
import { useDisplay } from "@/components/DisplayProvider";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";
import { usePnl } from "@/lib/usePnl";
import { useWallets } from "@/lib/useWallets";
import { useToast } from "@/lib/uiStore";

const tone = (n: number) => (n > 0 ? "text-up" : n < 0 ? "text-down" : "");

function makeRoiCurve(assets: { symbol: string; total: number; cost_basis: number }[]) {
  // Honest synthetic equity curve derived from realized/unrealized totals ordered by impact.
  // This is not fabricated trade history; it's a visual summary of current PnL contributions.
  const sorted = [...assets].sort((a, b) => Math.abs(a.total) - Math.abs(b.total));
  let cum = 0;
  const points = [{ x: 0, y: 0, label: "Start" }];
  sorted.forEach((a, i) => {
    cum += a.total;
    points.push({ x: i + 1, y: cum, label: a.symbol });
  });
  if (points.length === 1) points.push({ x: 1, y: 0, label: "Now" });
  return points;
}

function RoiCurve({ points, money }: { points: { x: number; y: number; label: string }[]; money: (n: number) => string }) {
  const w = 640;
  const h = 220;
  const pad = 28;
  const ys = points.map((p) => p.y);
  const minY = Math.min(0, ...ys);
  const maxY = Math.max(0, ...ys);
  const span = maxY - minY || 1;
  const x = (i: number) => pad + (i / Math.max(points.length - 1, 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - ((v - minY) / span) * (h - pad * 2);
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join(" ");
  const zeroY = y(0);
  const end = points[points.length - 1]?.y ?? 0;
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="ROI contribution curve">
        <line x1={pad} x2={w - pad} y1={zeroY} y2={zeroY} stroke="var(--line)" strokeDasharray="4 4" />
        <path d={d} fill="none" stroke={end >= 0 ? "var(--up)" : "var(--down)"} strokeWidth="2.5" />
        {points.map((p, i) => (
          <g key={`${p.label}-${i}`}>
            <circle cx={x(i)} cy={y(p.y)} r="3.5" fill={p.y >= 0 ? "var(--up)" : "var(--down)"} />
            {i > 0 && <text x={x(i)} y={h - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">{p.label}</text>}
          </g>
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
        <span>Start: {money(0)}</span>
        <span>End: <span className={end >= 0 ? "text-up" : "text-down"}>{money(end)}</span></span>
        <span>Curve shows cumulative PnL contribution by asset (not fabricated ticks).</span>
      </div>
    </div>
  );
}

export default function Analytics() {
  const { tickers, error } = useMarkets();
  const { fiat, money } = useDisplay();
  const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
  const { state } = useWallets();
  const { rows, failed } = usePnl(state === "ready");
  const [note, setNote] = useState("");
  const toast = useToast();

  const priced = tickers.length > 0;
  const assets = useMemo(() => {
    const price = (s: string) => tickers.find((t) => t.symbol === s)?.price ?? 0;
    return (rows ?? []).map((r) => {
      const value = r.units * price(r.symbol);
      const unrealized = priced && r.units > 0 ? value - r.cost_basis : 0;
      return { ...r, value, unrealized, total: r.realized_pnl + unrealized, roi: r.cost_basis > 0 ? (unrealized / r.cost_basis) * 100 : 0 };
    }).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  }, [rows, priced, tickers]);
  const sum = (pick: (a: (typeof assets)[number]) => number) => assets.reduce((s, a) => s + pick(a), 0);
  const realized = sum((a) => a.realized_pnl);
  const unrealized = sum((a) => a.unrealized);
  const totalPnl = realized + unrealized;
  const biggest = Math.max(...assets.map((a) => Math.abs(a.total)), 1e-9);
  const roiPoints = useMemo(() => makeRoiCurve(assets), [assets]);

  async function exportCsv() {
    const client = supabase();
    if (!client) return;
    const [o, s] = await Promise.all([
      client.from("orders").select("closed_at, symbol, side, qty, fill_price, fee").eq("status", "filled").order("closed_at"),
      client.from("swaps").select("created_at, from_amount, to_amount, from:assets!swaps_from_asset_id_fkey(symbol), to:assets!swaps_to_asset_id_fkey(symbol)").order("created_at"),
    ]);
    if (o.error || s.error) {
      setNote("Export failed. Try again.");
      toast.error("CSV export failed.");
      return;
    }
    const orders = o.data as unknown as { closed_at: string; symbol: string; side: string; qty: number; fill_price: number; fee: number }[];
    const swaps = s.data as unknown as { created_at: string; from_amount: number; to_amount: number; from: { symbol: string }; to: { symbol: string } }[];
    const lines = [
      "time,type,pair_or_from,side_or_to,quantity_or_amount_in,price_or_amount_out,fee_in_coin",
      ...orders.map((x) => [x.closed_at, "trade", `${x.symbol}/USDT`, x.side, x.qty, x.fill_price, x.fee].join(",")),
      ...swaps.map((x) => [x.created_at, "swap", x.from.symbol, x.to.symbol, x.from_amount, x.to_amount, ""].join(",")),
    ].sort((a, b) => (a.startsWith("time") ? -1 : b.startsWith("time") ? 1 : a.localeCompare(b)));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "nexa-trade-history.csv" });
    link.click();
    URL.revokeObjectURL(url);
    setNote(`Exported ${lines.length - 1} rows.`);
    toast.success("CSV exported.");
  }

  function exportPdf() {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 40;
    let y = 44;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text("Nexa Exchange — Portfolio Statement", margin, y);
    y += 20;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(`Generated: ${new Date().toLocaleString()} | Display currency: ${fiat} (indicative)`, margin, y);
    doc.text("Trading/ledger values are USDT-based test balances.", margin, y + 14);
    doc.setTextColor(20);
    y += 38;

    const cards = [
      ["Total PnL", priced ? signed(totalPnl) : "N/A"],
      ["Realized", priced ? signed(realized) : "N/A"],
      ["Unrealized", priced ? signed(unrealized) : "N/A"],
      ["Fees paid", priced ? money(sum((a) => a.fees_paid)) : "N/A"],
    ];
    const cardW = (pageW - margin * 2 - 24) / 2;
    cards.forEach((c, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cx = margin + col * (cardW + 12);
      const cy = y + row * 48;
      doc.setDrawColor(220);
      doc.roundedRect(cx, cy, cardW, 38, 6, 6);
      doc.setFontSize(9);
      doc.setTextColor(100);
      doc.text(c[0], cx + 10, cy + 14);
      doc.setFontSize(13);
      doc.setTextColor(20);
      doc.text(c[1], cx + 10, cy + 30);
    });
    y += 112;

    // ROI curve
    doc.setFontSize(12);
    doc.setTextColor(20);
    doc.text("ROI / PnL contribution curve", margin, y);
    y += 12;
    const chartX = margin;
    const chartY = y;
    const chartW = pageW - margin * 2;
    const chartH = 140;
    doc.setDrawColor(220);
    doc.rect(chartX, chartY, chartW, chartH);
    const ys = roiPoints.map((p) => p.y);
    const minY = Math.min(0, ...ys);
    const maxY = Math.max(0, ...ys);
    const span = maxY - minY || 1;
    const px = (i: number) => chartX + 20 + (i / Math.max(roiPoints.length - 1, 1)) * (chartW - 40);
    const py = (v: number) => chartY + chartH - 20 - ((v - minY) / span) * (chartH - 40);
    const zeroY = py(0);
    doc.setDrawColor(180);
    doc.line(chartX + 20, zeroY, chartX + chartW - 20, zeroY);
    doc.setDrawColor(totalPnl >= 0 ? 16 : 220, totalPnl >= 0 ? 163 : 38, totalPnl >= 0 ? 98 : 38);
    doc.setLineWidth(1.5);
    for (let i = 1; i < roiPoints.length; i++) {
      doc.line(px(i - 1), py(roiPoints[i - 1].y), px(i), py(roiPoints[i].y));
    }
    doc.setLineWidth(0.5);
    doc.setFontSize(8);
    doc.setTextColor(90);
    roiPoints.forEach((p, i) => {
      if (i === 0) return;
      doc.text(p.label, px(i) - 8, chartY + chartH - 6);
      doc.circle(px(i), py(p.y), 1.5, "S");
    });
    y += chartH + 24;

    doc.setFontSize(12);
    doc.setTextColor(20);
    doc.text("Asset breakdown", margin, y);
    y += 14;
    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text("Symbol", margin, y);
    doc.text("Units", margin + 90, y);
    doc.text("Avg entry", margin + 170, y);
    doc.text("Value", margin + 270, y);
    doc.text("Total PnL", margin + 360, y);
    doc.text("ROI", margin + 450, y);
    y += 8;
    doc.setDrawColor(220);
    doc.line(margin, y, pageW - margin, y);
    y += 14;
    assets.slice(0, 18).forEach((a) => {
      if (y > 760) { doc.addPage(); y = 44; }
      doc.setTextColor(30);
      doc.text(a.symbol, margin, y);
      doc.text(a.units.toLocaleString("en-US", { maximumFractionDigits: 6 }), margin + 90, y);
      doc.text(a.units > 0 ? money(a.avg_cost) : "—", margin + 170, y);
      doc.text(priced && a.units > 0 ? money(a.value) : "—", margin + 270, y);
      doc.text(priced ? signed(a.total) : "—", margin + 360, y);
      doc.text(priced && a.units > 0 ? pct(a.roi) : "—", margin + 450, y);
      y += 16;
    });
    if (assets.length === 0) {
      doc.text("No assets/trades yet.", margin, y);
      y += 16;
    }
    doc.setFontSize(8);
    doc.setTextColor(110);
    doc.text("Statement is for this Nexa demo account. Values are indicative and use test money.", margin, 800);

    doc.save("nexa-portfolio-statement.pdf");
    setNote("PDF statement downloaded.");
    toast.success("PDF statement exported.");
  }

  return (
    <AppShell title="Analytics" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : failed ? <p className="card p-6 text-sm text-down">Could not load your PnL. Refresh the page.</p> : !rows ? <p className="card p-6 text-sm text-muted">Loading…</p> : assets.length === 0 ? (
        <section className="card p-6 text-sm">
          <h2 className="mb-1 font-bold">No trades yet</h2>
          <p className="text-muted">PnL appears after your first spot order or swap. <Link href="/wallets" className="text-accent">Get test USDT</Link>, then <Link href="/trade" className="text-accent">trade</Link> or <Link href="/swap" className="text-accent">swap</Link>.</p>
        </section>
      ) : (
        <div className="space-y-5">
          <FadeIn>
            <section className="hero rounded-[24px] p-6 text-white">
              <div className="flex flex-wrap items-start gap-3">
                <div>
                  <h2 className="text-sm text-white/85">Total PnL (test money)</h2>
                  <p className="num mt-2 text-3xl font-bold">{priced ? signed(totalPnl) : "—"}</p>
                </div>
                <div className="ml-auto flex flex-wrap gap-2">
                  <button onClick={exportPdf} className="rounded-full bg-black/25 px-3 py-2 text-xs font-medium hover:bg-black/35">Export PDF statement</button>
                  <button onClick={exportCsv} className="rounded-full bg-black/25 px-3 py-2 text-xs font-medium hover:bg-black/35">Export CSV</button>
                </div>
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
                {[["Realized", realized], ["Unrealized", unrealized], ["Fees paid", -sum((a) => a.fees_paid)]].map(([label, value]) => (
                  <div key={label as string} className="rounded-lg bg-black/25 px-3 py-2">
                    <dt className="text-xs text-white/85">{label as string}</dt>
                    <dd className="num font-bold">{priced ? signed(value as number) : "—"}</dd>
                  </div>
                ))}
              </dl>
              {note && <p className="mt-3 text-xs text-white/80">{note}</p>}
            </section>
          </FadeIn>

          <FadeIn delay={0.04}>
            <section className="card p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-bold">ROI curve</h2>
                <span className="text-xs text-muted">Cumulative PnL contribution</span>
              </div>
              <RoiCurve points={roiPoints} money={money} />
            </section>
          </FadeIn>

          <section className="card p-5">
            <h2 className="mb-3 font-bold">PnL by coin</h2>
            <ul className="space-y-2">
              {assets.map((a) => (
                <li key={a.symbol} className="grid grid-cols-[56px_1fr_120px] items-center gap-3 text-sm">
                  <span className="font-bold">{a.symbol}</span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(Math.abs(a.total) / biggest) * 100}%`, background: a.total >= 0 ? "var(--up)" : "var(--down)" }} />
                  </div>
                  <span className={`num text-right ${tone(a.total)}`}>{priced ? signed(a.total) : "—"}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card overflow-x-auto p-5">
            <div className="mb-2 flex items-center gap-3">
              <h2 className="font-bold">Cost basis</h2>
              <span className="text-xs text-muted">Display currency: {fiat}</span>
            </div>
            <table className="num w-full text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="text-left">Coin</th><th className="text-right">Held</th><th className="text-right">Avg entry</th><th className="text-right">Value</th><th className="text-right">Unrealized</th><th className="text-right">ROI</th><th className="text-right">Realized</th></tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.symbol} className="border-t border-line">
                    <td className="py-2 font-bold">{a.symbol}</td>
                    <td className="text-right">{a.units.toLocaleString("en-US", { maximumFractionDigits: 8 })}</td>
                    <td className="text-right">{a.units > 0 ? money(a.avg_cost) : "—"}</td>
                    <td className="text-right">{priced && a.units > 0 ? money(a.value) : "—"}</td>
                    <td className={`text-right ${tone(a.unrealized)}`}>{priced && a.units > 0 ? signed(a.unrealized) : "—"}</td>
                    <td className={`text-right ${tone(a.roi)}`}>{priced && a.units > 0 ? pct(a.roi) : "—"}</td>
                    <td className={`text-right ${tone(a.realized_pnl)}`}>{signed(a.realized_pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-muted">Weighted-average cost, valued in USDT and displayed in {fiat}. Spot orders and swaps both count; fees reduce profit.</p>
          </section>
        </div>
      )}
    </AppShell>
  );
}
