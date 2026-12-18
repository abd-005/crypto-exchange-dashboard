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
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");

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

    // A verified TOTP factor means the password alone is not enough (aal1 -> aal2).
    const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!isSignUp && aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
      const { data: factors } = await client.auth.mfa.listFactors();
      const factor = factors?.totp.find((f) => f.status === "verified") ?? factors?.totp[0];
      if (factor) {
        setFactorId(factor.id);
        setCode("");
        setMessage({ text: "Enter the 6-digit code from your authenticator app.", error: false });
        return;
      }
    }
    router.push("/dashboard");
  }

  async function verifyMfa(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const client = supabase();
    if (!client || !factorId) return;
    setBusy(true);
    setMessage(null);
    const challenge = await client.auth.mfa.challenge({ factorId });
    if (challenge.error) {
      setBusy(false);
      return setMessage({ text: challenge.error.message, error: true });
    }
    const verified = await client.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: code.trim() });
    setBusy(false);
    if (verified.error) return setMessage({ text: verified.error.message, error: true });
    router.push("/dashboard");
  }

  const input = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";

  return (
    <main className="grid min-h-screen place-items-center p-5">
      <div className="card w-full max-w-sm p-6">
        <Link href="/" className="text-sm text-muted">← Nexa</Link>
        <h1 className="mt-3 text-xl font-bold">{factorId ? "Two-factor check" : isSignUp ? "Create account" : "Sign in"}</h1>
        {factorId ? (
          <form onSubmit={verifyMfa} className="mt-4 space-y-3">
            <p className="text-sm text-muted">Enter the code from your authenticator app to finish signing in.</p>
            <label className="block text-sm">Authentication code
              <input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code"
                value={code} onChange={(e) => setCode(e.target.value)} className={input} />
            </label>
            <button disabled={busy} className="w-full rounded-lg bg-accent py-2 text-sm font-semibold text-accent-ink disabled:opacity-60">
              {busy ? "Please wait…" : "Verify and continue"}
            </button>
            <button type="button" onClick={() => { setFactorId(null); setCode(""); }} className="text-sm text-muted hover:text-accent">
              Use a different account
            </button>
          </form>
        ) : (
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
        )}
        {message && <p role="alert" className={`mt-3 text-sm ${message.error ? "text-down" : "text-up"}`}>{message.text}</p>}
        {!factorId && !isSignUp && (
          <Link href="/forgot-password" className="mt-3 block text-sm text-accent hover:underline">Forgot password?</Link>
        )}
        <button onClick={() => { setIsSignUp(!isSignUp); setMessage(null); setFactorId(null); }} className="mt-4 text-sm text-muted hover:text-accent">
          {isSignUp ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </div>
    </main>
  );
}
