"use client";
import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function ForgotPassword() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const client = supabase();
    if (!client) return setMessage({ text: "Password reset is not configured yet.", error: true });
    const email = String(new FormData(e.currentTarget).get("email"));
    setBusy(true);
    setMessage(null);
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/reset-password`,
    });
    setBusy(false);
    setMessage(error
      ? { text: error.message, error: true }
      : { text: "If that email has an account, a reset link is on its way.", error: false });
  }

  return (
    <main className="grid min-h-screen place-items-center p-5">
      <div className="card w-full max-w-sm p-6">
        <Link href="/login" className="text-sm text-muted">← Back to sign in</Link>
        <h1 className="mt-3 text-xl font-bold">Reset password</h1>
        <p className="mt-2 text-sm text-muted">We will email you a secure link to choose a new password.</p>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <label className="block text-sm">Email
            <input name="email" type="email" required autoComplete="email"
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
          </label>
          <button disabled={busy} className="w-full rounded-lg bg-accent py-2 text-sm font-semibold text-accent-ink disabled:opacity-60">
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
        {message && <p role="alert" className={`mt-3 text-sm ${message.error ? "text-down" : "text-up"}`}>{message.text}</p>}
      </div>
    </main>
  );
}
