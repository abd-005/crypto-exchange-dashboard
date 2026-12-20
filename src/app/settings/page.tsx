"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";

type Profile = {
  full_name: string | null;
  preferred_fiat: string;
  preferred_theme: string;
  anti_phishing_code: string | null;
};
type Factor = { id: string; friendly_name: string | null; status: string };
type Enrollment = { id: string; qr: string; secret: string };
type ApiKey = {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
};
type Audit = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};
type Notice = { text: string; error: boolean };
type RecoveryCodesApi = {
  getStatus?: () => Promise<{ data: { total: number; remaining: number } | null; error: { message: string } | null }>;
  generate?: (params?: { friendlyName?: string }) => Promise<{ data: { codes: string[] } | null; error: { message: string } | null }>;
  regenerate?: () => Promise<{ data: { codes: string[] } | null; error: { message: string } | null }>;
};

const SCOPES = ["read", "trade", "withdraw"];

export default function Settings() {
  const { tickers, error } = useMarkets();
  const [state, setState] = useState<"loading" | "signed-out" | "ready" | "error">("loading");
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [profile, setProfile] = useState<Profile>({ full_name: "", preferred_fiat: "USD", preferred_theme: "dark", anti_phishing_code: "" });
  const [password, setPassword] = useState({ next: "", confirm: "" });
  const [factors, setFactors] = useState<Factor[]>([]);
  const [aal, setAal] = useState("aal1");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(["read"]);
  const [newKey, setNewKey] = useState<{ key: string; name: string } | null>(null);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [busy, setBusy] = useState("");
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportSubject, setSupportSubject] = useState("");
  const [supportBody, setSupportBody] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<{ total: number; remaining: number } | null>(null);
  const [recoveryAvailable, setRecoveryAvailable] = useState<boolean | null>(null);
  const [sessionInfo, setSessionInfo] = useState<{ idHint: string; createdAt: string | null; lastSignInAt: string | null } | null>(null);

  const field = "mt-1 w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm";
  const button = "rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-ink disabled:opacity-60";
  const secondary = "rounded-full border border-line bg-surface-2 px-4 py-2 text-sm disabled:opacity-60";
  const show = (text: string, isError = false) => setNotice({ text, error: isError });

  const reload = useCallback(async () => {
    const client = supabase();
    if (!client) return setState("signed-out");
    const { data: auth, error: authError } = await client.auth.getSession();
    if (authError) return setState("error");
    if (!auth.session) return setState("signed-out");

    const [p, f, a, k, l] = await Promise.all([
      client.from("profiles").select("full_name, preferred_fiat, preferred_theme, anti_phishing_code").eq("id", auth.session.user.id).maybeSingle(),
      client.auth.mfa.listFactors(),
      client.auth.mfa.getAuthenticatorAssuranceLevel(),
      client.from("api_keys").select("id, name, key_prefix, scopes, created_at, revoked_at, last_used_at").order("created_at", { ascending: false }),
      client.from("audit_logs").select("id, action, entity_type, entity_id, metadata, created_at").order("created_at", { ascending: false }).limit(50),
    ]);
    if (p.error) return setState("error");

    setUserId(auth.session.user.id);
    setEmail(auth.session.user.email ?? "");
    // This SDK version has no auth.listSessions(). Never fabricate device metadata;
    // show the current session only, using facts from getSession().
    setSessionInfo({
      idHint: auth.session.access_token.slice(-8),
      createdAt: auth.session.user.created_at ?? null,
      lastSignInAt: auth.session.user.last_sign_in_at ?? null,
    });
    const recovery = (client.auth.mfa as unknown as { recoveryCodes?: RecoveryCodesApi }).recoveryCodes;
    const supported = typeof recovery?.getStatus === "function";
    setRecoveryAvailable(supported);
    if (supported && recovery?.getStatus) {
      try {
        const status = await recovery.getStatus();
        if (!status.error && status.data) {
          setRecoveryStatus(status.data);
          setRecoveryAvailable(true);
        } else {
          setRecoveryAvailable(false);
        }
      } catch {
        // The method exists in types but this project has not enabled the experimental feature.
        setRecoveryAvailable(false);
      }
    }
    if (p.data) setProfile({
      full_name: p.data.full_name ?? "",
      preferred_fiat: p.data.preferred_fiat,
      preferred_theme: p.data.preferred_theme,
      anti_phishing_code: p.data.anti_phishing_code ?? "",
    });
    setFactors((f.data?.totp ?? []).map((x) => ({ id: x.id, friendly_name: x.friendly_name ?? null, status: x.status })));
    setAal(a.data?.currentLevel ?? "aal1");
    if (!k.error) setKeys((k.data ?? []) as ApiKey[]);
    if (!l.error) setAudit((l.data ?? []) as Audit[]);
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request returns
    void reload();
  }, [reload]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setNotice(null);
    await fn();
    setBusy("");
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    await run("profile", async () => {
      const client = supabase()!;
      const { error: failed } = await client.from("profiles").update({
        full_name: (profile.full_name ?? "").trim() || null,
        preferred_fiat: profile.preferred_fiat,
        preferred_theme: profile.preferred_theme,
        anti_phishing_code: (profile.anti_phishing_code ?? "").trim() || null,
      }).eq("id", userId);
      show(failed ? failed.message : "Profile saved.", !!failed);
    });
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.next !== password.confirm) return show("Passwords do not match.", true);
    await run("password", async () => {
      const { error: failed } = await supabase()!.auth.updateUser({ password: password.next });
      show(failed ? failed.message : "Password updated. Other sessions stay signed in until you revoke them below.", !!failed);
      if (!failed) setPassword({ next: "", confirm: "" });
    });
  }

  async function signOutOthers() {
    await run("devices", async () => {
      const { error: failed } = await supabase()!.auth.signOut({ scope: "others" });
      show(failed ? failed.message : "All other devices have been signed out.", !!failed);
    });
  }

  async function revokeSession(idHint: string) {
    // listSessions() is not available in the installed SDK. Only the current session
    // is shown, so revoking it would sign the user out of this browser.
    await run(`session:${idHint}`, async () => {
      const { error: failed } = await supabase()!.auth.signOut({ scope: "local" });
      show(failed ? failed.message : "Current session revoked. You have been signed out.", !!failed);
      if (!failed) {
        setSessionInfo(null);
        setState("signed-out");
      }
    });
  }

  async function sendSupport(e: React.FormEvent) {
    e.preventDefault();
    // SMTP is not configured. Fail gracefully without pretending to send.
    show("Support email is not configured yet. Please try again once support is enabled.", true);
    setSupportOpen(false);
    setSupportSubject("");
    setSupportBody("");
  }

  async function generateRecoveryCodes(regenerate = false) {
    const client = supabase();
    if (!client) return show("Sign in to manage recovery codes.", true);
    const recovery = (client.auth.mfa as unknown as { recoveryCodes?: RecoveryCodesApi }).recoveryCodes;
    if (!recovery) return show("Recovery codes are not available in this Supabase Auth version.", true);
    await run("recovery", async () => {
      try {
        const result = regenerate
          ? recovery.regenerate
            ? await recovery.regenerate()
            : { data: null, error: { message: "Recovery code regeneration is not available in this Supabase Auth version." } }
          : recovery.generate
            ? await recovery.generate({ friendlyName: "Nexa Recovery Codes" })
            : { data: null, error: { message: "Recovery codes are not available in this Supabase Auth version." } };
        if (result.error) return show(result.error.message, true);
        if (!result.data?.codes?.length) return show("Recovery codes are not available in this Supabase Auth version.", true);
        setRecoveryCodes(result.data.codes);
        setRecoveryStatus({ total: result.data.codes.length, remaining: result.data.codes.length });
        setRecoveryAvailable(true);
        show("Store these recovery codes somewhere safe. They are shown only once.");
      } catch {
        // Experimental flag not enabled in this client.
        setRecoveryAvailable(false);
        show("Recovery codes are not available in this Supabase Auth version.", true);
      }
    });
  }

  async function startEnroll() {
    await run("enroll", async () => {
      const { data, error: failed } = await supabase()!.auth.mfa.enroll({ factorType: "totp", friendlyName: "Nexa Authenticator" });
      if (failed || !data) return show(failed?.message ?? "Could not start enrollment.", true);
      setEnrollment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    });
  }

  async function verifyEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollment) return;
    await run("verify", async () => {
      const client = supabase()!;
      const challenge = await client.auth.mfa.challenge({ factorId: enrollment.id });
      if (challenge.error || !challenge.data) return show(challenge.error?.message ?? "Could not start challenge.", true);
      const verified = await client.auth.mfa.verify({ factorId: enrollment.id, challengeId: challenge.data.id, code });
      if (verified.error) return show(verified.error.message, true);
      setEnrollment(null);
      setCode("");
      show("Two-factor authentication is active.");
      await reload();
    });
  }

  async function unenroll(id: string) {
    await run(`unenroll:${id}`, async () => {
      const { error: failed } = await supabase()!.auth.mfa.unenroll({ factorId: id });
      show(failed ? failed.message : "Authenticator removed.", !!failed);
      if (!failed) await reload();
    });
  }

  async function challengeCurrent() {
    const factor = factors.find((f) => f.status === "verified");
    if (!factor) return show("No verified authenticator found.", true);
    await run("challenge", async () => {
      const client = supabase()!;
      const challenge = await client.auth.mfa.challenge({ factorId: factor.id });
      if (challenge.error || !challenge.data) return show(challenge.error?.message ?? "Could not start challenge.", true);
      const verified = await client.auth.mfa.verify({ factorId: factor.id, challengeId: challenge.data.id, code });
      if (verified.error) return show(verified.error.message, true);
      setCode("");
      show("This session is now verified for secure actions.");
      await reload();
    });
  }

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    await run("create-key", async () => {
      const { data, error: failed } = await supabase()!.rpc("create_api_key", { p_name: keyName.trim(), p_scopes: keyScopes });
      if (failed) return show(failed.message, true);
      const row = data as { key?: string; name?: string } | null;
      if (row?.key) setNewKey({ key: row.key, name: row.name ?? keyName.trim() });
      setKeyName("");
      setKeyScopes(["read"]);
      show("API key created. Copy it now; the secret is shown once.");
      await reload();
    });
  }

  async function revokeKey(id: string) {
    await run(`revoke:${id}`, async () => {
      const { error: failed } = await supabase()!.rpc("revoke_api_key", { p_key_id: id });
      show(failed ? failed.message : "API key revoked.", !!failed);
      if (!failed) await reload();
    });
  }

  const verified = factors.some((f) => f.status === "verified");
  const unverified = factors.filter((f) => f.status !== "verified");

  return (
    <AppShell title="Settings" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="mx-auto max-w-4xl space-y-5">
          <section className="card p-5">
            <div className="flex flex-wrap items-start gap-4">
              <div>
                <h2 className="text-lg font-bold">Security settings</h2>
                <p className="mt-1 text-sm text-muted">Manage your account, password, two-factor auth, and API keys.</p>
                <p className="mt-2 text-xs text-muted">Signed in as <span className="num text-fg">{email}</span> · session level <span className="num text-fg">{aal}</span></p>
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <Link href="/settings/kyc" className={secondary}>KYC verification</Link>
                <Link href="/admin" className={secondary}>Admin console</Link>
                <button type="button" onClick={() => setSupportOpen(true)} className={secondary}>Support</button>
              </div>
            </div>
            {notice && <p role="alert" className={`mt-4 rounded-lg border px-3 py-2 text-sm ${notice.error ? "border-down/30 text-down" : "border-up/30 text-up"}`}>{notice.text}</p>}
          </section>

          <section className="card p-5">
            <h3 className="text-base font-bold">Profile</h3>
            <form onSubmit={saveProfile} className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="block text-sm">Full name<input value={profile.full_name ?? ""} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} className={field} /></label>
              <label className="block text-sm">Anti-phishing code<input value={profile.anti_phishing_code ?? ""} onChange={(e) => setProfile({ ...profile, anti_phishing_code: e.target.value })} placeholder="Shown in genuine emails" className={field} /></label>
              <label className="block text-sm">Preferred fiat
                <select value={profile.preferred_fiat} onChange={(e) => setProfile({ ...profile, preferred_fiat: e.target.value })} className={field}>
                  {["USD", "EUR", "GBP", "BDT"].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="block text-sm">Theme preference
                <select value={profile.preferred_theme} onChange={(e) => setProfile({ ...profile, preferred_theme: e.target.value })} className={field}>
                  {["dark", "light"].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <div className="md:col-span-2"><button disabled={busy === "profile"} className={button}>{busy === "profile" ? "Saving..." : "Save profile"}</button></div>
            </form>
          </section>

          <section className="card p-5">
            <h3 className="text-base font-bold">Password</h3>
            <form onSubmit={changePassword} className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="block text-sm">New password<input type="password" value={password.next} onChange={(e) => setPassword({ ...password, next: e.target.value })} minLength={8} required autoComplete="new-password" className={field} /></label>
              <label className="block text-sm">Confirm password<input type="password" value={password.confirm} onChange={(e) => setPassword({ ...password, confirm: e.target.value })} minLength={8} required autoComplete="new-password" className={field} /></label>
              <div className="md:col-span-2 flex flex-wrap gap-3">
                <button disabled={busy === "password"} className={button}>{busy === "password" ? "Updating..." : "Change password"}</button>
                <Link href="/forgot-password" className={secondary}>Forgot password</Link>
              </div>
            </form>
          </section>

          <section className="card p-5">
            <h3 className="text-base font-bold">Devices &amp; sessions</h3>
            <p className="mt-1 text-sm text-muted">This SDK cannot list sessions, so only the current session is shown. Device names and locations are never invented.</p>
            {sessionInfo ? (
              <div className="mt-4 rounded-xl border border-up/40 bg-up/5 px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <p className="text-sm font-medium">Current session</p>
                    <p className="num mt-1 text-xs text-muted">ID ending ...{sessionInfo.idHint}</p>
                    <p className="mt-1 text-xs text-muted">
                      Last sign-in: {sessionInfo.lastSignInAt ? new Date(sessionInfo.lastSignInAt).toLocaleString() : "Not available"}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Account created: {sessionInfo.createdAt ? new Date(sessionInfo.createdAt).toLocaleDateString() : "Not available"}
                    </p>
                  </div>
                  <div className="ml-auto flex flex-wrap gap-3">
                    <span className="rounded-full bg-up/15 px-3 py-1 text-xs font-bold text-up">This browser</span>
                    <button onClick={() => revokeSession(sessionInfo.idHint)} disabled={busy === `session:${sessionInfo.idHint}`} className="text-xs text-down">
                      {busy === `session:${sessionInfo.idHint}` ? "Revoking..." : "Revoke this session"}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">No active session found.</p>
            )}
            <p className="mt-4 text-xs text-muted">You can still sign out every other browser or device at once.</p>
            <button onClick={signOutOthers} disabled={busy === "devices"} className={`mt-2 ${secondary}`}>{busy === "devices" ? "Signing out..." : "Sign out other devices"}</button>
          </section>

          <section className="card p-5">
            <h3 className="text-base font-bold">Trusted devices</h3>
            <p className="mt-1 text-sm text-muted">Trusted-device management is not available in this Supabase Auth version. Use ?Sign out other devices? to remove sessions you do not recognize.</p>
          </section>

          <section className="card p-5">
            <div className="flex flex-wrap items-start gap-3">
              <div>
                <h3 className="text-base font-bold">Two-factor authentication</h3>
                <p className="mt-1 text-sm text-muted">Use an authenticator app. Withdrawals and API key actions require a verified 2FA session when 2FA is enabled.</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${verified ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{verified ? "Enabled" : "Not enabled"}</span>
            </div>

            {verified && (
              <div className="mt-4 space-y-3">
                {factors.filter((f) => f.status === "verified").map((f) => (
                  <div key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium">{f.friendly_name || "Authenticator"}</p>
                      <p className="num text-xs text-muted">{f.id}</p>
                    </div>
                    <button onClick={() => unenroll(f.id)} disabled={busy === `unenroll:${f.id}`} className={`ml-auto ${secondary}`}>{busy === `unenroll:${f.id}` ? "Removing..." : "Remove"}</button>
                  </div>
                ))}
                <div className="rounded-xl border border-line p-4">
                  <p className="text-sm font-medium">Verify this session for secure actions</p>
                  <p className="mt-1 text-xs text-muted">If you signed in before enabling 2FA, enter a current code to raise this session to aal2.</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" inputMode="numeric" className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm" />
                    <button onClick={challengeCurrent} disabled={busy === "challenge" || code.length < 6} className={button}>{busy === "challenge" ? "Verifying..." : "Verify session"}</button>
                  </div>
                </div>
              </div>
            )}

            {!verified && !enrollment && (
              <button onClick={startEnroll} disabled={busy === "enroll"} className={`mt-4 ${button}`}>{busy === "enroll" ? "Starting..." : "Set up authenticator"}</button>
            )}

            {enrollment && (
              <form onSubmit={verifyEnroll} className="mt-4 space-y-4 rounded-xl border border-line bg-surface-2 p-4">
                <p className="text-sm font-medium">Scan this QR code in Google Authenticator, 1Password, Authy, or similar.</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- QR is an SVG data URL from Supabase, not a remote asset */}
                <img src={enrollment.qr} alt="Authenticator QR code" className="h-44 w-44 rounded-lg bg-white p-2" />
                <label className="block text-sm">Manual setup key<input readOnly value={enrollment.secret} className={`${field} num`} /></label>
                <label className="block text-sm">Authenticator code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" inputMode="numeric" required className={field} /></label>
                <div className="flex flex-wrap gap-3">
                  <button disabled={busy === "verify"} className={button}>{busy === "verify" ? "Verifying..." : "Enable 2FA"}</button>
                  <button type="button" onClick={() => { setEnrollment(null); setCode(""); }} className={secondary}>Cancel</button>
                </div>
              </form>
            )}

            {unverified.length > 0 && !enrollment && (
              <div className="mt-4 space-y-2">
                <p className="text-xs text-muted">Unverified enrollments</p>
                {unverified.map((f) => (
                  <div key={f.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm">
                    <span>{f.friendly_name || "Authenticator"} ({f.status})</span>
                    <button onClick={() => unenroll(f.id)} disabled={busy === `unenroll:${f.id}`} className="ml-auto text-xs text-down">Remove</button>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 rounded-xl border border-line bg-surface-2 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <p className="text-sm font-medium">2FA recovery codes</p>
                  <p className="mt-1 text-xs text-muted">Use a recovery code if you lose access to your authenticator app.</p>
                </div>
                {recoveryStatus && <span className="ml-auto rounded-full bg-up/15 px-3 py-1 text-xs font-bold text-up">{recoveryStatus.remaining} of {recoveryStatus.total} remaining</span>}
              </div>
              {recoveryAvailable === false ? (
                <p className="mt-3 text-sm text-muted">Recovery codes are not available in this Supabase Auth version.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-3">
                  <button onClick={() => generateRecoveryCodes(false)} disabled={busy === "recovery" || !verified} className={button}>
                    {busy === "recovery" ? "Generating..." : "Generate recovery codes"}
                  </button>
                  {recoveryStatus && (
                    <button onClick={() => generateRecoveryCodes(true)} disabled={busy === "recovery"} className={secondary}>Regenerate codes</button>
                  )}
                </div>
              )}
              {!verified && <p className="mt-2 text-xs text-muted">Enable an authenticator first to generate recovery codes.</p>}
              {recoveryCodes && (
                <div className="mt-4 rounded-lg border border-up/30 bg-up/5 p-4">
                  <p className="text-sm font-medium">Save these now. They are shown only once.</p>
                  <ul className="num mt-3 grid gap-2 sm:grid-cols-2">
                    {recoveryCodes.map((value) => <li key={value} className="rounded border border-line bg-surface px-3 py-2 text-sm">{value}</li>)}
                  </ul>
                  <button onClick={() => setRecoveryCodes(null)} className={`mt-3 ${secondary}`}>I have saved these codes</button>
                </div>
              )}
            </div>
          </section>

          <section className="card p-5">
            <h3 className="text-base font-bold">API keys</h3>
            <p className="mt-1 text-sm text-muted">Keys are shown once. Only the SHA-256 hash is stored. Creating or revoking a key requires a 2FA-verified session when 2FA is enabled.</p>

            {newKey && (
              <div className="mt-4 rounded-xl border border-up/30 bg-up/5 p-4">
                <p className="text-sm font-medium">New key created: {newKey.name}</p>
                <p className="mt-1 text-xs text-muted">Copy this now. You will not be able to see it again.</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <input readOnly value={newKey.key} className={`${field} num mt-0`} />
                  <button onClick={async () => { await navigator.clipboard.writeText(newKey.key); show("API key copied."); }} className={secondary}>Copy</button>
                </div>
              </div>
            )}

            <form onSubmit={createKey} className="mt-4 grid gap-4 md:grid-cols-[1fr_auto_auto] md:items-end">
              <label className="block text-sm">Key name<input value={keyName} onChange={(e) => setKeyName(e.target.value)} required maxLength={80} placeholder="Trading bot" className={field} /></label>
              <div className="flex flex-wrap gap-3 text-sm">
                {SCOPES.map((scope) => (
                  <label key={scope} className="flex items-center gap-2"><input type="checkbox" checked={keyScopes.includes(scope)} onChange={(e) => setKeyScopes((s) => e.target.checked ? [...s, scope] : s.filter((v) => v !== scope))} />{scope}</label>
                ))}
              </div>
              <button disabled={busy === "create-key"} className={button}>{busy === "create-key" ? "Creating..." : "Create key"}</button>
            </form>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted"><tr><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Prefix</th><th className="py-2 pr-3">Scopes</th><th className="py-2 pr-3">Created</th><th className="py-2">Status</th></tr></thead>
                <tbody>
                  {keys.length === 0 && <tr><td colSpan={5} className="py-4 text-muted">No API keys yet.</td></tr>}
                  {keys.map((k) => (
                    <tr key={k.id} className="border-t border-line align-top">
                      <td className="py-3 pr-3 font-medium">{k.name}</td>
                      <td className="num py-3 pr-3 text-muted">{k.key_prefix}...</td>
                      <td className="py-3 pr-3 text-muted">{(k.scopes ?? []).join(", ") || "—"}</td>
                      <td className="num py-3 pr-3 text-muted">{new Date(k.created_at).toLocaleString()}</td>
                      <td className="py-3">
                        {k.revoked_at ? <span className="text-xs text-muted">Revoked {new Date(k.revoked_at).toLocaleDateString()}</span>
                          : <button onClick={() => revokeKey(k.id)} disabled={busy === `revoke:${k.id}`} className="text-xs text-down">{busy === `revoke:${k.id}` ? "Revoking..." : "Revoke"}</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card p-5">
            <h3 className="text-base font-bold">Security activity</h3>
            <p className="mt-1 text-sm text-muted">Recent sensitive actions recorded for your account.</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted"><tr><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Action</th><th className="py-2">Details</th></tr></thead>
                <tbody>
                  {audit.length === 0 && <tr><td colSpan={3} className="py-4 text-muted">No security activity yet.</td></tr>}
                  {audit.map((a) => (
                    <tr key={a.id} className="border-t border-line align-top">
                      <td className="num whitespace-nowrap py-3 pr-3 text-muted">{new Date(a.created_at).toLocaleString()}</td>
                      <td className="py-3 pr-3 font-medium">{a.action}</td>
                      <td className="num py-3 text-xs text-muted">{JSON.stringify(a.metadata ?? {})}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {supportOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-5" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setSupportOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="support-title" className="card w-full max-w-md p-5">
            <div className="flex items-center gap-3">
              <h2 id="support-title" className="text-base font-bold">Contact support</h2>
              <button onClick={() => setSupportOpen(false)} aria-label="Close support" className="ml-auto text-muted hover:text-accent">?</button>
            </div>
            <p className="mt-1 text-sm text-muted">Support email is not configured yet. This form cannot send messages right now.</p>
            <form onSubmit={sendSupport} className="mt-4 space-y-3">
              <label className="block text-sm">Subject<input value={supportSubject} onChange={(e) => setSupportSubject(e.target.value)} required className={field} /></label>
              <label className="block text-sm">Message<textarea value={supportBody} onChange={(e) => setSupportBody(e.target.value)} required rows={4} className={field} /></label>
              <div className="flex flex-wrap gap-3">
                <button className={button}>Send message</button>
                <button type="button" onClick={() => setSupportOpen(false)} className={secondary}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
