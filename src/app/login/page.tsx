"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { supabase } from "@/lib/supabase";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [isSignUp, setIsSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<"google" | "magic" | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(() => {
    const err = params.get("error");
    if (err === "auth_callback_failed") return { text: "Sign-in link could not be completed. Please try again.", error: true };
    return null;
  });
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const client = supabase();
    if (!client) return setMessage({ text: "Sign in is not configured yet.", error: true });

    const form = new FormData(e.currentTarget);
    const formEmail = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    setMessage(null);
    const { data, error } = isSignUp
      ? await client.auth.signUp({
          email: formEmail,
          password,
          options: { data: { full_name: String(form.get("name") ?? "") }, emailRedirectTo: `${location.origin}/auth/callback?next=/dashboard` },
        })
      : await client.auth.signInWithPassword({ email: formEmail, password });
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

  async function signInWithGoogle() {
    const client = supabase();
    if (!client) return setMessage({ text: "Sign in is not configured yet.", error: true });
    setOauthBusy("google");
    setMessage(null);
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${location.origin}/auth/callback?next=/dashboard` },
    });
    if (error) {
      setOauthBusy(null);
      setMessage({ text: error.message, error: true });
    }
    // On success the browser navigates away.
  }

  async function sendMagicLink() {
    const client = supabase();
    if (!client) return setMessage({ text: "Sign in is not configured yet.", error: true });
    const trimmed = email.trim();
    if (!trimmed) return setMessage({ text: "Enter your email address first.", error: true });
    setOauthBusy("magic");
    setMessage(null);
    const { error } = await client.auth.signInWithOtp({
      email: trimmed,
      options: { emailRedirectTo: `${location.origin}/auth/callback?next=/dashboard` },
    });
    setOauthBusy(null);
    if (error) return setMessage({ text: error.message, error: true });
    setMessage({ text: "Check your email for a sign-in link.", error: false });
  }

  const input = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";
  const anyBusy = busy || oauthBusy !== null;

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
              {busy ? "Please wait..." : "Verify and continue"}
            </button>
            <button type="button" onClick={() => { setFactorId(null); setCode(""); }} className="text-sm text-muted hover:text-accent">
              Use a different account
            </button>
          </form>
        ) : (
          <>
            <div className="mt-4 space-y-3">
              <button type="button" onClick={signInWithGoogle} disabled={anyBusy}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor"><path d="M21.35 11.1H12.18v2.96h5.27c-.23 1.5-1.8 4.4-5.27 4.4-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.8 0 3.01.77 3.7 1.43l2.52-2.43C16.8 4.24 14.72 3.2 12.18 3.2 7.32 3.2 3.4 7.16 3.4 12s3.92 8.8 8.78 8.8c5.07 0 8.43-3.56 8.43-8.58 0-.58-.06-1.02-.14-1.46Z"/></svg>
                {oauthBusy === "google" ? "Redirecting..." : "Continue with Google"}
              </button>
              <p className="text-xs text-muted">Google sign-in works when the Google provider is configured in Supabase.</p>
            </div>

            <div className="my-4 flex items-center gap-3 text-xs text-muted">
              <div className="h-px flex-1 bg-line" />
              <span>or</span>
              <div className="h-px flex-1 bg-line" />
            </div>

            <form onSubmit={submit} className="space-y-3">
              {isSignUp && (
                <label className="block text-sm">Full name
                  <input name="name" required autoComplete="name" className={input} />
                </label>
              )}
              <label className="block text-sm">Email
                <input name="email" type="email" required autoComplete="email" value={email}
                  onChange={(e) => setEmail(e.target.value)} className={input} />
              </label>
              <label className="block text-sm">Password
                <input name="password" type="password" required minLength={isSignUp ? 8 : undefined}
                  autoComplete={isSignUp ? "new-password" : "current-password"} className={input} />
              </label>
              <button disabled={anyBusy} className="w-full rounded-lg bg-accent py-2 text-sm font-semibold text-accent-ink disabled:opacity-60">
                {busy ? "Please wait..." : isSignUp ? "Create account" : "Sign in"}
              </button>
            </form>

            {!isSignUp && (
              <button type="button" onClick={sendMagicLink} disabled={anyBusy}
                className="mt-3 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60">
                {oauthBusy === "magic" ? "Sending link..." : "Email me a magic link"}
              </button>
            )}
          </>
        )}
        {message && <p role="alert" className={`mt-3 text-sm ${message.error ? "text-down" : "text-up"}`}>{message.text}</p>}
        {!factorId && !isSignUp && (
          <Link href="/forgot-password" className="mt-3 block text-sm text-accent hover:underline">Forgot password?</Link>
        )}
        {!factorId && (
          <button onClick={() => { setIsSignUp(!isSignUp); setMessage(null); setFactorId(null); }} className="mt-4 text-sm text-muted hover:text-accent">
            {isSignUp ? "Already have an account? Sign in" : "New here? Create an account"}
          </button>
        )}
      </div>
    </main>
  );
}

export default function Login() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center text-sm text-muted">Loading...</main>}><LoginForm /></Suspense>;
}
