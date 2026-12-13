"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import CommandMenu from "./CommandMenu";
import ThemeToggle from "./ThemeToggle";
import { NAV, NavIcon } from "./nav";

// The open/closed state lives on <html data-sidebar> and in localStorage.
// CSS reads the attribute, so it is correct before React loads (no flash).
function toggleSidebar() {
  const el = document.documentElement;
  const next = el.dataset.sidebar === "rail" ? "full" : "rail";
  el.dataset.sidebar = next;
  try { localStorage.setItem("sidebar", next); } catch {}
}

export default function AppShell({ children, title, live }: { children: React.ReactNode; title: string; live: boolean }) {
  const path = usePathname();
  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <aside className="sidebar fixed inset-y-0 left-0 z-20 hidden flex-col md:flex">
        <div className="flex h-16 items-center gap-2 px-4">
          <Link href="/" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent font-bold text-accent-ink">N</Link>
          <span className="side-label text-lg font-bold">Nexa</span>
        </div>
        <nav aria-label="Main" className="scroll-thin flex-1 space-y-1 overflow-y-auto py-3 pl-3">
          {NAV.map((n) => {
            const active = n.href === path;
            const inner = (
              <>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${active ? "bg-accent text-accent-ink" : "bg-surface-2"}`}>
                  <NavIcon d={n.icon} />
                </span>
                <span className="side-label flex-1 whitespace-nowrap">{n.label}</span>
                {!n.href && <span className="side-label mr-3 rounded-full border border-line px-2 text-[10px]">Soon</span>}
              </>
            );
            return n.href ? (
              <Link key={n.label} href={n.href} title={n.label} aria-current={active ? "page" : undefined}
                className={`nav-item ${active ? "nav-active" : "text-muted hover:text-fg"}`}>{inner}</Link>
            ) : (
              <span key={n.label} title={`${n.label} (coming soon)`} aria-disabled="true" className="nav-item text-muted">{inner}</span>
            );
          })}
        </nav>
        <button onClick={toggleSidebar} className="m-3 flex items-center gap-3 rounded-full p-1 text-sm text-muted hover:text-fg" aria-label="Collapse or expand sidebar">
          <span className="side-chevron grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2"><NavIcon d="M15 6l-6 6 6 6" /></span>
          <span className="side-label">Collapse</span>
        </button>
      </aside>

      <div className="app-main md:py-2 md:pr-2">
        <div className="min-h-screen bg-surface md:min-h-[calc(100vh-1rem)] md:rounded-xl md:border md:border-line">
          <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur-md md:rounded-t-xl">
            <h1 className="mr-auto text-xl font-bold">{title}</h1>
            <CommandMenu />
            <span className="flex items-center gap-2 text-xs text-muted">
              <span className={`h-2 w-2 rounded-full ${live ? "bg-up" : "bg-down"}`} />{live ? "Live" : "Reconnecting"}
            </span>
            <ThemeToggle />
          </header>
          <main className="p-4">{children}</main>
        </div>
      </div>

      <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-surface p-2 md:hidden">
        {NAV.filter((n) => n.href).map((n) => (
          <Link key={n.label} href={n.href!} aria-current={n.href === path ? "page" : undefined}
            className={`flex flex-col items-center gap-1 px-4 py-1 text-xs ${n.href === path ? "text-accent" : "text-muted"}`}>
            <NavIcon d={n.icon} />{n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
