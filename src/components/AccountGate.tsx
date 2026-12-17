import Link from "next/link";

export default function AccountGate({ state }: { state: "loading" | "signed-out" | "error" }) {
  return (
    <section className="card p-6 text-sm">
      {state === "loading" && <p className="text-muted">Loading…</p>}
      {state === "error" && <p className="text-down">Could not load your wallets. Refresh the page.</p>}
      {state === "signed-out" && <p><Link href="/login" className="font-bold text-accent">Sign in</Link> to see your wallets.</p>}
    </section>
  );
}
