"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NAV } from "./nav";

export default function CommandMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const router = useRouter();

  const open = () => {
    if (dialog.current?.open) return;
    setQuery("");
    dialog.current?.showModal();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = NAV.filter((n) => n.href && n.label.toLowerCase().includes(query.toLowerCase()));
  const go = (href: string) => { dialog.current?.close(); router.push(href); };

  return (
    <>
      <button onClick={open} className="flex items-center gap-3 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-sm text-muted">
        Search <kbd className="num hidden rounded border border-line px-1.5 text-xs sm:inline">Ctrl K</kbd>
      </button>
      <dialog ref={dialog} onClick={(e) => e.target === dialog.current && dialog.current?.close()}
        className="m-auto mt-24 w-[min(28rem,calc(100%-2rem))] rounded-xl border border-line bg-surface p-3 text-fg backdrop:bg-black/50 backdrop:backdrop-blur-sm">
        <form onSubmit={(e) => { e.preventDefault(); if (results[0]?.href) go(results[0].href); }}>
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pages" aria-label="Search pages"
            className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm" />
        </form>
        <ul className="mt-2">
          {results.map((n) => (
            <li key={n.label}><button onClick={() => go(n.href!)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2">{n.label}</button></li>
          ))}
          {results.length === 0 && <li className="px-3 py-2 text-sm text-muted">No page found.</li>}
        </ul>
      </dialog>
    </>
  );
}
