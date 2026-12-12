"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ThemeToggle from "./ThemeToggle";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/markets", label: "Markets" },
];

export default function Shell({ children, live }: { children: React.ReactNode; live?: boolean }) {
  const path = usePathname();
  const link = (n: (typeof NAV)[number]) => (
    <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}
      className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${path === n.href ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}>
      {n.label}
    </Link>
  );
  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4">
          <Link href="/" className="text-lg font-bold">Nexa<span className="text-accent">.</span></Link>
          <nav className="hidden gap-1 md:flex">{NAV.map(link)}</nav>
          <div className="ml-auto flex items-center gap-3">
            {live !== undefined && (
              <span className="flex items-center gap-2 text-xs text-muted">
                <span className={`h-2 w-2 rounded-full ${live ? "bg-up" : "bg-down"}`} />{live ? "Live" : "Reconnecting"}
              </span>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-surface p-2 md:hidden">{NAV.map(link)}</nav>
    </div>
  );
}
