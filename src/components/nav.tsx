export const NAV: { label: string; href?: string; icon: string }[] = [
  { label: "Overview", href: "/dashboard", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { label: "Markets", href: "/markets", icon: "M4 19V9M10 19V5M16 19v-7M21 19H3" },
  { label: "Spot Trade", href: "/trade", icon: "M7 4v16M17 4v16M5 8h4v7H5zM15 6h4v8h-4z" },
  { label: "Swap", href: "/swap", icon: "M4 8h15l-4-4M20 16H5l4 4" },
  { label: "Wallets", href: "/wallets", icon: "M3 7h16v12H3zM3 7l12-3v3M15 13h4" },
  { label: "Analytics", href: "/analytics", icon: "M12 3a9 9 0 1 0 9 9h-9zM15 3.5A9 9 0 0 1 20.5 9H15z" },
  { label: "Earn", href: "/earn", icon: "M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8" },
  { label: "Alerts", href: "/alerts", icon: "M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" },
  { label: "Settings", href: "/settings", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6" },
];

export function NavIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
