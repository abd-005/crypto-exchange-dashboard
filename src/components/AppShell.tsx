"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import AccountMenu from "./AccountMenu";
import CommandMenu from "./CommandMenu";
import NotificationDrawer from "./NotificationDrawer";
import ThemeToggle from "./ThemeToggle";
import { NAV, NavIcon } from "./nav";
import { type Ticker } from "@/lib/markets";
import DisplayControls from "./DisplayControls";
import { useDisplay } from "./DisplayProvider";

const HOME_ICON = "M3 11l9-8 9 8M5 10v10h14V10M9 20v-6h6v6";

// The open/closed state lives on <html data-sidebar> and in localStorage.
// CSS reads the attribute, so it is correct before React loads (no flash).
function toggleSidebar() {
  const el = document.documentElement;
  const next = el.dataset.sidebar === "rail" ? "full" : "rail";
  el.dataset.sidebar = next;
  try { localStorage.setItem("sidebar", next); } catch {}
}

export default function AppShell({ children, title, tickers, error }: { children: React.ReactNode; title: string; tickers: Ticker[]; error: boolean }) {
  const path = usePathname();
  const { compactMoney } = useDisplay();
  const mobileTabs = useRef<HTMLDivElement>(null);
  // Each route starts with the first tabs visible; the public-home button stays pinned outside the scroller.
  useEffect(() => { if (mobileTabs.current) mobileTabs.current.scrollLeft = 0; }, [path]);
  const live = tickers.length > 0 && !error;
  const volume = tickers.reduce((s, t) => s + t.volume, 0);
  const btc = tickers.find((t) => t.symbol === "BTC");
  const stats = [
    { label: "24h volume", value: volume ? compactMoney(volume) : "—" },
    { label: "Gainers", value: tickers.length ? `${tickers.filter((t) => t.change > 0).length}/${tickers.length}` : "—" },
    { label: "BTC share", value: btc && volume ? `${((btc.volume / volume) * 100).toFixed(1)}%` : "—" },
  ];

  return (
    <div className="stage">
      <div className="frame">
        <div className="panel">
          <div className="cut cut-logo">
            <Link href="/" className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-accent font-bold text-accent-ink">N</span>
              <span className="text-lg font-bold">Nexa</span>
            </Link>
          </div>

          <div className="cut cut-side">
            <nav aria-label="Main" className="capsule">
              {NAV.map((n) => {
                const inner = (
                  <>
                    <span className="nav-dot"><NavIcon d={n.icon} /></span>
                    <span className="side-label whitespace-nowrap pr-3">{n.label}</span>
                    {!n.href && <span className="side-label ml-auto mr-2 text-[10px] opacity-80">Soon</span>}
                  </>
                );
                return n.href ? (
                  <Link key={n.label} href={n.href} title={n.label} aria-current={n.href === path ? "page" : undefined} className="nav-item">{inner}</Link>
                ) : (
                  <span key={n.label} title={`${n.label} (coming soon)`} aria-disabled="true" className="nav-item opacity-70">{inner}</span>
                );
              })}
              <button onClick={toggleSidebar} aria-label="Collapse or expand sidebar" className="nav-item w-full">
                <span className="nav-dot side-chevron"><NavIcon d="M15 6l-6 6 6 6" /></span>
                <span className="side-label">Collapse</span>
              </button>
            </nav>
            <ThemeToggle />
          </div>

          <dl className="cut cut-stats">
            {stats.map((s) => (
              <div key={s.label} className="flex items-baseline gap-2 whitespace-nowrap">
                <dt className="text-xs text-muted">{s.label}</dt>
                <dd className="num text-sm font-bold">{s.value}</dd>
              </div>
            ))}
          </dl>

          <div className="content">
            <header className="content-head">
              <h1 className="mr-auto text-lg font-bold md:text-xl">{title}</h1>
              <span className="hidden sm:inline"><CommandMenu /></span>
              <DisplayControls />
              <NotificationDrawer />
              <span className="hidden items-center gap-2 text-xs text-muted md:flex">
                <span className={`h-2 w-2 rounded-full ${live ? "bg-up" : "bg-down"}`} />{live ? "Live" : "Reconnecting"}
              </span>
              <AccountMenu />
              <span className="md:hidden"><ThemeToggle /></span>
            </header>
            <main className="content-body scroll-thin">{children}</main>
          </div>
        </div>
      </div>

      <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface p-2 md:hidden">
        <Link href="/" aria-label="Home" title="Go to public homepage"
          className="flex shrink-0 flex-col items-center gap-1 border-r border-line px-3 py-1 text-[11px] text-muted">
          <NavIcon d={HOME_ICON} />Home
        </Link>
        <div ref={mobileTabs} className="scroll-thin flex flex-1 gap-0 overflow-x-auto">
          {NAV.filter((n) => n.href).map((n) => (
            <Link key={n.label} href={n.href!} aria-current={n.href === path ? "page" : undefined}
              className={`flex shrink-0 flex-col items-center gap-1 px-3 py-1 text-[11px] ${n.href === path ? "text-accent" : "text-muted"}`}>
              <NavIcon d={n.icon} />{n.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

