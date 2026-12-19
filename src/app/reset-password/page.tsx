"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const code = params.get("code");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const input = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";

  useEffect(() => {
    let active = true;
    const client = supabase();
    if (!client) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no client means no recovery session
      setMessage({ text: "Password reset is not configured yet.", error: true });
      return;
    }
    (async () => {
      if (code) {
        const { error } = await client.auth.exchangeCodeForSession(code);
        if (error) {
          if (active) setMessage({ text: error.message, error: true });
          return;
        }
      } else {
        const { data } = await client.auth.getSession();
        if (!data.session) {
          if (active) setMessage({ text: "Open the reset link from your email to continue.", error: true });
          return;
        }
      }
      if (active) setReady(true);
    })();
    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" && active) setReady(true);
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [code]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const client = supabase();
    if (!client) return;
    const password = String(new FormData(e.currentTarget).get("password"));
    const confirm = String(new FormData(e.currentTarget).get("confirm"));
    if (password !== confirm) return setMessage({ text: "Passwords do not match.", error: true });
    setBusy(true);
    setMessage(null);
    const { error } = await client.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMessage({ text: error.message, error: true });
    setMessage({ text: "Password updated. Sign in with your new password.", error: false });
    router.push("/login");
  }

  return (
    <main className="grid min-h-screen place-items-center p-5">
      <div className="card w-full max-w-sm p-6">
        <Link href="/" className="text-sm text-muted">← Nexa</Link>
        <h1 className="mt-3 text-xl font-bold">Choose a new password</h1>
        {ready ? (
          <form onSubmit={submit} className="mt-4 space-y-3">
            <label className="block text-sm">New password
              <input name="password" type="password" required minLength={8} autoComplete="new-password" className={input} />
            </label>
            <label className="block text-sm">Confirm password
              <input name="confirm" type="password" required minLength={8} autoComplete="new-password" className={input} />
            </label>
            <button disabled={busy} className="w-full rounded-lg bg-accent py-2 text-sm font-semibold text-accent-ink disabled:opacity-60">
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        ) : (
          <p className="mt-4 text-sm text-muted">Checking your reset link…</p>
        )}
        {message && <p role="alert" className={`mt-3 text-sm ${message.error ? "text-down" : "text-up"}`}>{message.text}</p>}
      </div>
    </main>
  );
}

export default function ResetPassword() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center text-sm text-muted">Loading…</main>}><ResetForm /></Suspense>;
}
