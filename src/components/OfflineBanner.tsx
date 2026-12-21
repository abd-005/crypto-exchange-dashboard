"use client";
import { useEffect, useState } from "react";

export default function OfflineBanner() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (online) return null;
  return (
    <div role="status" aria-live="polite" className="sticky top-0 z-[60] border-b border-[rgba(245,158,11,.35)] bg-[rgba(245,158,11,.14)] px-4 py-2 text-center text-xs font-medium text-fg backdrop-blur">
      You&apos;re offline. Live prices and account actions may be stale until the connection returns.
    </div>
  );
}
