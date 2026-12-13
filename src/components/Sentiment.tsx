"use client";
import { useEffect, useState } from "react";

export default function Sentiment() {
  const [data, setData] = useState<{ value: number; label: string } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/sentiment")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setError(true));
  }, []);

  return (
    <section className="card p-5 text-center">
      <h2 className="text-left font-semibold">Fear &amp; Greed</h2>
      <svg viewBox="0 0 120 68" className="mx-auto mt-2 w-44" aria-hidden="true">
        <path d="M10 60a50 50 0 0 1 100 0" fill="none" stroke="var(--line)" strokeWidth="10" strokeLinecap="round" />
        {data && (
          <path d="M10 60a50 50 0 0 1 100 0" fill="none" stroke="var(--accent)" strokeWidth="10" strokeLinecap="round"
            pathLength="100" strokeDasharray={`${data.value} 100`} />
        )}
      </svg>
      <p className="num -mt-6 text-2xl font-bold">{data?.value ?? "—"}</p>
      <p className="text-sm text-muted">{error ? "Unavailable right now" : data?.label ?? "Loading…"}</p>
      <p className="mt-2 text-[10px] text-muted">Source: alternative.me</p>
    </section>
  );
}
