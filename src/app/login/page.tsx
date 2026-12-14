"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function Login() {
  const router = useRouter();
  const [isSignUp, setIsSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const client = supabase();
    if (!client) return setMessage({ text: "Sign in is not configured yet.", error: true });

    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    setMessage(null);
    const { data, error } = isSignUp
      ? await client.auth.signUp({
          email,
          password,
          options: { data: { full_name: String(form.get("name")) }, emailRedirectTo: `${location.origin}/dashboard` },
        })
      : await client.auth.signInWithPassword({ email, password });
    setBusy(false);

    if (error) return setMessage({ text: error.message, error: true });
    // With email verification on, sign up returns no session until the link is clicked.
    if (!data.session) return setMessage({ text: "Check your email and click the verification link.", error: false });
    router.push("/dashboard");
  }

  const input = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";

  return (
    <main className="grid min-h-screen place-items-center p-5">
      <div className="card w-full max-w-sm p-6">
        <Link href="/" className="text-sm text-muted">← Nexa</Link>
        <h1 className="mt-3 text-xl font-bold">{isSignUp ? "Create account" : "Sign in"}</h1>
        <form onSubmit={submit} className="mt-4 space-y-3">
          {isSignUp && (
            <label className="block text-sm">Full name
              <input name="name" required autoComplete="name" className={input} />
            </label>
          )}
          <label className="block text-sm">Email
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <label className="block text-sm">Password
            <input name="password" type="password" required minLength={isSignUp ? 8 : undefined}
              autoComplete={isSignUp ? "new-password" : "current-password"} className={input} />
          </label>
          <button disabled={busy} className="w-full rounded-lg bg-accent py-2 text-sm font-semibold text-accent-ink disabled:opacity-60">
            {busy ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}
          </button>
        </form>
        {message && <p role="alert" className={`mt-3 text-sm ${message.error ? "text-down" : "text-up"}`}>{message.text}</p>}
        <button onClick={() => { setIsSignUp(!isSignUp); setMessage(null); }} className="mt-4 text-sm text-muted hover:text-accent">
          {isSignUp ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </div>
    </main>
  );
}
