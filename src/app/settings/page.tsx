"use client";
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

  async function startEnroll() {
    await run("enroll", async () => {
      const { data, error: failed } = await supabase()!.auth.mfa.enroll({ factorType: "totp", friendlyName: "Nexa Authenticator" });
      if (failed || !data) return show(failed?.message ?? "Could not start enrollment.", true);
      setEnrollment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setCode("");
      show("Scan the QR code, then enter a 6-digit code to confirm.");
    });
  }

  async function verifyEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollment) return;
    await run("verify", async () => {
      const client = supabase()!;
      const challenge = await client.auth.mfa.challenge({ factorId: enrollment.id });
      if (challenge.error) return show(challenge.error.message, true);
      const verified = await client.auth.mfa.verify({ factorId: enrollment.id, challengeId: challenge.data.id, code: code.trim() });
      if (verified.error) return show(verified.error.message, true);
      setEnrollment(null);
      setCode("");
      show("Two-factor authentication enabled. Your session is now aal2.");
      await reload();
    });
  }

  async function verifyExisting(e: React.FormEvent) {
    e.preventDefault();
    const factor = factors[0];
    if (!factor) return;
    await run("challenge", async () => {
      const client = supabase()!;
      const challenge = await client.auth.mfa.challenge({ factorId: factor.id });
      if (challenge.error) return show(challenge.error.message, true);
      const verified = await client.auth.mfa.verify({ factorId: factor.id, challengeId: challenge.data.id, code: code.trim() });
      if (verified.error) return show(verified.error.message, true);
      setCode("");
      show("Two-factor code accepted. Withdrawals and API keys are unlocked.");
      await reload();
    });
  }

  async function unenroll(factorId: string) {
    await run(`unenroll:${factorId}`, async () => {
      const { error: failed } = await supabase()!.auth.mfa.unenroll({ factorId });
      show(failed ? failed.message : "Authenticator removed.", !!failed);
      await reload();
    });
  }

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    if (keyScopes.length === 0) return show("Choose at least one scope.", true);
    await run("create-key", async () => {
      const { data, error: failed } = await supabase()!.rpc("create_api_key", { p_name: keyName.trim(), p_scopes: keyScopes });
      if (failed) return show(failed.message, true);
      const created = data as { key: string; name: string } | null;
      if (!created?.key) return show("Key created but the plaintext was not returned. Revoke and recreate it.", true);
      setNewKey({ key: created.key, name: created.name });
      setKeyName("");
      show("New key created. Copy it now — it will not be shown again.");
      await reload();
    });
  }

  async function revokeKey(id: string) {
    await run(`revoke:${id}`, async () => {
      const { error: failed } = await supabase()!.rpc("revoke_api_key", { p_key_id: id });
      show(failed ? failed.message : "API key revoked.", !!failed);
      await reload();
    });
  }

  function toggleScope(s: string) {
    setKeyScopes((current) => current.includes(s) ? current.filter((x) => x !== s) : [...current, s]);
  }

  return (
    <AppShell title="Settings" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="space-y-5">
          {notice && <p role="alert" className={`card p-4 text-sm ${notice.error ? "text-down" : "text-up"}`}>{notice.text}</p>}

          <section className="card p-5">
            <h2 className="font-bold">Profile</h2>
            <p className="mt-1 text-xs text-muted">Signed in as {email}</p>
            <form onSubmit={saveProfile} className="mt-4 grid max-w-2xl gap-3 sm:grid-cols-2">
              <label className="block text-sm">Full name
                <input value={profile.full_name ?? ""} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} className={field} />
              </label>
              <label className="block text-sm">Preferred fiat
                <select value={profile.preferred_fiat} onChange={(e) => setProfile({ ...profile, preferred_fiat: e.target.value })} className={field}>
                  {["USD", "EUR", "GBP", "BDT"].map((f) => <option key={f}>{f}</option>)}
                </select>
              </label>
              <label className="block text-sm">Theme
                <select value={profile.preferred_theme} onChange={(e) => setProfile({ ...profile, preferred_theme: e.target.value })} className={field}>
                  <option value="dark">Dark</option><option value="light">Light</option>
                </select>
              </label>
              <label className="block text-sm">Anti-phishing code
                <input value={profile.anti_phishing_code ?? ""} onChange={(e) => setProfile({ ...profile, anti_phishing_code: e.target.value })} className={field} placeholder="Shown in security emails" />
              </label>
              <div><button disabled={!!busy} className={button}>{busy === "profile" ? "Saving..." : "Save profile"}</button></div>
            </form>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="font-bold">Password</h2>
              <form onSubmit={changePassword} className="mt-4 space-y-3">
                <label className="block text-sm">New password
                  <input type="password" minLength={8} required autoComplete="new-password" value={password.next}
                    onChange={(e) => setPassword({ ...password, next: e.target.value })} className={field} />
                </label>
                <label className="block text-sm">Confirm password
                  <input type="password" minLength={8} required autoComplete="new-password" value={password.confirm}
                    onChange={(e) => setPassword({ ...password, confirm: e.target.value })} className={field} />
                </label>
                <button disabled={!!busy} className={button}>{busy === "password" ? "Updating..." : "Change password"}</button>
              </form>
            </section>

            <section className="card p-5">
              <h2 className="font-bold">Sessions</h2>
              <p className="mt-2 text-sm text-muted">Sign out every other device while keeping this session active.</p>
              <button onClick={signOutOthers} disabled={!!busy} className={`mt-4 ${secondary}`}>
                {busy === "devices" ? "Signing out..." : "Sign out other devices"}
              </button>
              <p className="mt-3 text-xs text-muted">Current assurance level: <span className="num font-bold">{aal}</span></p>
            </section>
          </div>

          <section className="card p-5">
            <h2 className="font-bold">Two-factor authentication (TOTP)</h2>
            <p className="mt-1 text-sm text-muted">Withdrawals and API keys require aal2 once an authenticator is verified.</p>
            {enrollment ? (
              <form onSubmit={verifyEnroll} className="mt-4 max-w-md space-y-3">
                <div className="inline-block rounded-xl border border-line bg-white p-3">
                  {/* Supabase returns a data URL for the SVG QR code. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={enrollment.qr} alt="Authenticator QR code" width={180} height={180} />
                </div>
                <p className="break-all text-xs text-muted">Manual secret: <span className="num text-foreground">{enrollment.secret}</span></p>
                <input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="6-digit code" aria-label="Verification code"
                  value={code} onChange={(e) => setCode(e.target.value)} className={field} />
                <div className="flex gap-2">
                  <button disabled={!!busy} className={button}>{busy === "verify" ? "Verifying..." : "Enable authenticator"}</button>
                  <button type="button" onClick={() => { setEnrollment(null); setCode(""); }} className={secondary}>Cancel</button>
                </div>
              </form>
            ) : (
              <div className="mt-4 space-y-3">
                {factors.map((f) => (
                  <div key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3">
                    <span className="text-sm font-bold">{f.friendly_name || "Authenticator"}</span>
                    <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">{f.status}</span>
                    {aal === "aal2"
                      ? <button onClick={() => unenroll(f.id)} disabled={!!busy} className={`ml-auto ${secondary}`}>Remove</button>
                      : <form onSubmit={verifyExisting} className="ml-auto flex gap-2">
                          <input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="6-digit code" aria-label="Verification code"
                            value={code} onChange={(e) => setCode(e.target.value)} className="w-32 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm" />
                          <button disabled={!!busy} className={secondary}>{busy === "challenge" ? "Checking..." : "Verify"}</button>
                        </form>}
                  </div>
                ))}
                {factors.length === 0 && <p className="text-sm text-muted">No authenticator enrolled yet.</p>}
                <div className="flex gap-2">
                  {factors.length === 0
                    ? <button onClick={startEnroll} disabled={!!busy} className={button}>{busy === "enroll" ? "Starting..." : "Enroll authenticator"}</button>
                    : <button onClick={startEnroll} disabled={!!busy} className={secondary}>Add another authenticator</button>}
                </div>
              </div>
            )}
          </section>

          <section className="card p-5">
            <h2 className="font-bold">API keys</h2>
            <p className="mt-1 text-sm text-muted">Only a SHA-256 hash is stored. The plaintext key appears once, immediately after creation.</p>
            {newKey && (
              <div className="mt-4 rounded-xl border border-accent/40 bg-accent/10 p-4">
                <p className="text-sm font-bold text-accent">Copy this key now — it will not be shown again.</p>
                <code className="num mt-2 block break-all rounded-lg bg-surface px-3 py-2 text-xs">{newKey.key}</code>
                <button onClick={() => { void navigator.clipboard?.writeText(newKey.key); show("Key copied to clipboard."); }} className={`mt-2 ${secondary}`}>Copy key</button>
              </div>
            )}
            <form onSubmit={createKey} className="mt-4 flex flex-wrap items-end gap-3">
              <label className="text-sm">Name
                <input required maxLength={80} value={keyName} onChange={(e) => setKeyName(e.target.value)} className={`w-56 ${field}`} placeholder="Trading bot" />
              </label>
              <fieldset className="flex flex-wrap gap-3 text-sm">
                <legend className="mb-1 text-xs text-muted">Scopes</legend>
                {SCOPES.map((s) => (
                  <label key={s} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={keyScopes.includes(s)} onChange={() => toggleScope(s)} /> {s}
                  </label>
                ))}
              </fieldset>
              <button disabled={!!busy} className={button}>{busy === "create-key" ? "Creating..." : "Create key"}</button>
            </form>
            <div className="mt-4 overflow-x-auto">
              <table className="num w-full min-w-[640px] text-sm">
                <thead className="text-xs text-muted">
                  <tr><th className="text-left">Name</th><th className="text-left">Prefix</th><th className="text-left">Scopes</th><th className="text-left">Created</th><th className="text-right">Status</th></tr>
                </thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k.id} className="border-t border-line">
                      <td className="py-2 font-bold">{k.name}</td>
                      <td className="text-xs text-muted">{k.key_prefix}…</td>
                      <td className="text-xs">{k.scopes.join(", ")}</td>
                      <td className="text-xs text-muted">{new Date(k.created_at).toLocaleString()}</td>
                      <td className="text-right">
                        {k.revoked_at
                          ? <span className="text-xs text-muted">Revoked</span>
                          : <button onClick={() => revokeKey(k.id)} disabled={!!busy} className="rounded-full border border-line px-3 py-1 text-xs disabled:opacity-60">Revoke</button>}
                      </td>
                    </tr>
                  ))}
                  {keys.length === 0 && <tr><td colSpan={5} className="py-3 text-sm text-muted">No API keys yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card overflow-x-auto p-5">
            <h2 className="font-bold">Security activity</h2>
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-xs text-muted">
                <tr><th className="text-left">Time</th><th className="text-left">Action</th><th className="text-left">Entity</th><th className="text-left">Details</th></tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-t border-line">
                    <td className="py-2 text-xs text-muted">{new Date(a.created_at).toLocaleString()}</td>
                    <td className="font-bold">{a.action}</td>
                    <td className="text-xs text-muted">{a.entity_type}</td>
                    <td className="max-w-[320px] truncate text-xs text-muted">{JSON.stringify(a.metadata)}</td>
                  </tr>
                ))}
                {audit.length === 0 && <tr><td colSpan={4} className="py-3 text-sm text-muted">No security events yet.</td></tr>}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </AppShell>
  );
}
