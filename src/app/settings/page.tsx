"use client";
import Link from "next/link";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { useMarkets } from "@/lib/useMarkets";
import { useWallets } from "@/lib/useWallets";

export default function SettingsPage() {
  const { tickers, error } = useMarkets();
  const { state } = useWallets();

  return (
    <AppShell title="Settings" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="mx-auto max-w-2xl space-y-5">
          <section className="card p-5">
            <h2 className="text-lg font-bold">Account settings</h2>
            <p className="mt-1 text-sm text-muted">Manage verification and account access from here.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Link href="/settings/kyc" className="rounded-2xl border border-line bg-surface-2 p-4 hover:border-accent">
                <p className="font-bold">KYC verification</p>
                <p className="mt-1 text-sm text-muted">Submit identity details and documents (3-step wizard).</p>
              </Link>
              <Link href="/admin" className="rounded-2xl border border-line bg-surface-2 p-4 hover:border-accent">
                <p className="font-bold">Admin console</p>
                <p className="mt-1 text-sm text-muted">Admins can review KYC, withdrawals, config, and audit logs.</p>
              </Link>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
