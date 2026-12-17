"use client";
import { useState } from "react";
import { useNotifications } from "@/lib/useNotifications";

export default function NotificationDrawer() {
  const [open, setOpen] = useState(false);
  const { notices, unread, markRead } = useNotifications(true);

  async function openDrawer() {
    setOpen((v) => !v);
  }

  async function markAll() {
    await markRead(notices.filter((n) => !n.read).map((n) => n.id));
  }

  return (
    <div className="relative">
      <button onClick={openDrawer} aria-label="Notifications" aria-expanded={open} className="relative rounded-full border border-line bg-surface-2 p-2 text-muted hover:text-fg">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" />
        </svg>
        {unread > 0 && <span className="num absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-ink">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-80 rounded-xl border border-line bg-surface p-3 shadow-lg">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-sm font-bold">Notifications</h2>
            {unread > 0 && <button onClick={markAll} className="ml-auto text-xs text-accent">Mark all read</button>}
          </div>
          {notices.length === 0 ? <p className="py-4 text-center text-sm text-muted">No notifications yet.</p> : (
            <ul className="scroll-thin max-h-72 space-y-2 overflow-auto">
              {notices.map((n) => (
                <li key={n.id} className={`rounded-lg border border-line px-3 py-2 text-sm ${n.read ? "opacity-70" : "bg-surface-2"}`}>
                  <p className="font-medium">{n.title}</p>
                  <p className="text-xs text-muted">{n.body}</p>
                  <time className="mt-1 block text-[11px] text-muted">{new Date(n.created_at).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
