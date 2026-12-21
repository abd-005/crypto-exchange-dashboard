"use client";
import { useEffect } from "react";
import { useUIStore } from "@/lib/uiStore";

const toneClass: Record<string, string> = {
  success: "border-[rgba(16,185,129,.35)] bg-[rgba(16,185,129,.14)] text-fg",
  error: "border-[rgba(255,82,82,.35)] bg-[rgba(255,82,82,.14)] text-fg",
  info: "border-line bg-surface-2 text-fg",
};

export default function ToastProvider() {
  const toasts = useUIStore((s) => s.toasts);
  const dismiss = useUIStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) => window.setTimeout(() => dismiss(t.id), 3200));
    return () => timers.forEach(clearTimeout);
  }, [toasts, dismiss]);

  return (
    <div aria-live="polite" aria-label="Notifications" className="pointer-events-none fixed right-4 top-4 z-[70] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} role="status" className={`pointer-events-auto rounded-[16px] border px-4 py-3 text-sm shadow-lg backdrop-blur ${toneClass[t.tone]}`}>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: t.tone === "success" ? "var(--up)" : t.tone === "error" ? "var(--down)" : "var(--accent)" }} />
            <p className="flex-1">{t.message}</p>
            <button onClick={() => dismiss(t.id)} className="text-xs text-muted hover:text-fg" aria-label="Dismiss notification">×</button>
          </div>
        </div>
      ))}
    </div>
  );
}
