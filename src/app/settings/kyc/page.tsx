"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AccountGate from "@/components/AccountGate";
import AppShell from "@/components/AppShell";
import { supabase } from "@/lib/supabase";
import { useMarkets } from "@/lib/useMarkets";

type Step = 1 | 2 | 3;
type KycStatus = "pending" | "approved" | "rejected" | null;

type Existing = {
  full_name: string;
  date_of_birth: string;
  country: string;
  address_line1: string;
  address_city: string;
  address_postal: string;
  document_type: "passport" | "national_id" | "drivers_license";
  document_front_path: string;
  document_back_path: string | null;
  selfie_path: string | null;
  status: "pending" | "approved" | "rejected";
  review_notes: string | null;
};

const field = "w-full rounded-xl border border-line bg-surface-2 px-3 py-2";

export default function KycPage() {
  const { tickers, error } = useMarkets();
  const [state, setState] = useState<"loading" | "signed-out" | "ready" | "error">("loading");
  const [step, setStep] = useState<Step>(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<KycStatus>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [form, setForm] = useState({
    fullName: "", dob: "", country: "", address1: "", city: "", postal: "",
    docType: "passport" as Existing["document_type"],
  });
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [paths, setPaths] = useState<{ front?: string; back?: string | null; selfie?: string | null }>({});

  const load = useCallback(async () => {
    const client = supabase();
    if (!client) return setState("signed-out");
    const { data: auth } = await client.auth.getSession();
    if (!auth.session) return setState("signed-out");
    const { data, error: failed } = await client.from("kyc_submissions")
      .select("full_name,date_of_birth,country,address_line1,address_city,address_postal,document_type,document_front_path,document_back_path,selfie_path,status,review_notes")
      .maybeSingle();
    if (failed) return setState("error");
    if (data) {
      const row = data as Existing;
      setForm({
        fullName: row.full_name, dob: row.date_of_birth, country: row.country,
        address1: row.address_line1, city: row.address_city, postal: row.address_postal,
        docType: row.document_type,
      });
      setStatus(row.status);
      setNotes(row.review_notes);
      setPaths({ front: row.document_front_path, back: row.document_back_path, selfie: row.selfie_path });
      setStep(3);
    }
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load fetches then sets state
    void load();
  }, [load]);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function canNext1() {
    return form.fullName && form.dob && form.country && form.address1 && form.city && form.postal;
  }

  async function uploadFile(file: File, uid: string, label: string) {
    const ext = (file.name.split(".").pop() || "bin").toLowerCase();
    const path = `${uid}/${label}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase()!.storage.from("kyc-documents").upload(path, file, { upsert: true });
    if (upErr) throw upErr;
    return path;
  }

  async function submit() {
    const client = supabase();
    if (!client) return;
    setBusy(true); setMessage("");
    try {
      const { data: auth } = await client.auth.getSession();
      const uid = auth.session?.user.id;
      if (!uid) throw new Error("Not signed in");
      if (!paths.front && !front) throw new Error("Front document is required");

      const frontPath = front ? await uploadFile(front, uid, "front") : paths.front!;
      const backPath = back ? await uploadFile(back, uid, "back") : (paths.back ?? null);
      const selfiePath = selfie ? await uploadFile(selfie, uid, "selfie") : (paths.selfie ?? null);

      const payload = {
        user_id: uid,
        full_name: form.fullName.trim(),
        date_of_birth: form.dob,
        country: form.country.trim(),
        address_line1: form.address1.trim(),
        address_city: form.city.trim(),
        address_postal: form.postal.trim(),
        document_type: form.docType,
        document_front_path: frontPath,
        document_back_path: backPath,
        selfie_path: selfiePath,
        status: "pending" as const,
        review_notes: null,
        reviewed_at: null,
        reviewed_by: null,
        updated_at: new Date().toISOString(),
      };

      const { error: upsertErr } = await client.from("kyc_submissions").upsert(payload, { onConflict: "user_id" });
      if (upsertErr) throw upsertErr;
      setPaths({ front: frontPath, back: backPath, selfie: selfiePath });
      setStatus("pending");
      setNotes(null);
      setStep(3);
      setMessage("KYC submitted. Status: pending review.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setBusy(false);
    }
  }

  const locked = status === "approved";

  return (
    <AppShell title="KYC Verification" tickers={tickers} error={error}>
      {state !== "ready" ? <AccountGate state={state} /> : (
        <div className="mx-auto max-w-2xl space-y-5">
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Identity verification</h2>
                <p className="text-sm text-muted">3-step KYC: details, document upload, review/submit.</p>
              </div>
              <Link href="/settings" className="text-sm font-bold text-accent">Back to settings</Link>
            </div>

            <div className="mb-5 flex gap-2">
              {[1, 2, 3].map((n) => (
                <button key={n} onClick={() => !locked && setStep(n as Step)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${step === n ? "bg-accent text-accent-ink" : "border border-line bg-surface-2"}`}>
                  {n}. {n === 1 ? "Details" : n === 2 ? "Documents" : "Review"}
                </button>
              ))}
            </div>

            {status && (
              <p className="mb-4 text-sm">
                Status: <span className={`font-bold ${status === "approved" ? "text-up" : status === "rejected" ? "text-down" : "text-muted"}`}>{status}</span>
                {notes ? <span className="text-muted"> - {notes}</span> : null}
              </p>
            )}

            {step === 1 && (
              <div className="space-y-3">
                <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Full legal name</span><input className={field} value={form.fullName} onChange={(e) => set("fullName", e.target.value)} disabled={locked} /></label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Date of birth</span><input type="date" className={field} value={form.dob} onChange={(e) => set("dob", e.target.value)} disabled={locked} /></label>
                  <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Country</span><input className={field} value={form.country} onChange={(e) => set("country", e.target.value)} disabled={locked} /></label>
                </div>
                <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Address line 1</span><input className={field} value={form.address1} onChange={(e) => set("address1", e.target.value)} disabled={locked} /></label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm"><span className="mb-1 block text-xs text-muted">City</span><input className={field} value={form.city} onChange={(e) => set("city", e.target.value)} disabled={locked} /></label>
                  <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Postal code</span><input className={field} value={form.postal} onChange={(e) => set("postal", e.target.value)} disabled={locked} /></label>
                </div>
                <button disabled={!canNext1() || locked} onClick={() => setStep(2)} className="rounded-full bg-accent px-5 py-2.5 font-bold text-accent-ink disabled:opacity-60">Continue to documents</button>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Document type</span>
                  <select className={field} value={form.docType} onChange={(e) => set("docType", e.target.value as Existing["document_type"])} disabled={locked}>
                    <option value="passport">Passport</option>
                    <option value="national_id">National ID</option>
                    <option value="drivers_license">Driver&apos;s license</option>
                  </select>
                </label>
                <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Document front (required)</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFront(e.target.files?.[0] ?? null)} disabled={locked} className={field} />
                  {paths.front && <span className="mt-1 block text-xs text-muted">Uploaded: {paths.front.split("/").pop()}</span>}
                </label>
                <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Document back (optional)</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setBack(e.target.files?.[0] ?? null)} disabled={locked} className={field} />
                  {paths.back && <span className="mt-1 block text-xs text-muted">Uploaded: {paths.back.split("/").pop()}</span>}
                </label>
                <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Selfie (optional)</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setSelfie(e.target.files?.[0] ?? null)} disabled={locked} className={field} />
                  {paths.selfie && <span className="mt-1 block text-xs text-muted">Uploaded: {paths.selfie.split("/").pop()}</span>}
                </label>
                <div className="flex gap-2">
                  <button onClick={() => setStep(1)} className="rounded-full border border-line bg-surface-2 px-5 py-2.5 font-bold">Back</button>
                  <button disabled={locked || (!front && !paths.front)} onClick={() => setStep(3)} className="rounded-full bg-accent px-5 py-2.5 font-bold text-accent-ink disabled:opacity-60">Continue to review</button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
                  <p><span className="text-muted">Name:</span> {form.fullName || "-"}</p>
                  <p><span className="text-muted">DOB:</span> {form.dob || "-"}</p>
                  <p><span className="text-muted">Country:</span> {form.country || "-"}</p>
                  <p><span className="text-muted">Address:</span> {[form.address1, form.city, form.postal].filter(Boolean).join(", ") || "-"}</p>
                  <p><span className="text-muted">Document:</span> {form.docType}</p>
                  <p><span className="text-muted">Front:</span> {(front?.name || paths.front?.split("/").pop()) ?? "missing"}</p>
                  <p><span className="text-muted">Back:</span> {(back?.name || paths.back?.split("/").pop()) ?? "none"}</p>
                  <p><span className="text-muted">Selfie:</span> {(selfie?.name || paths.selfie?.split("/").pop()) ?? "none"}</p>
                </div>
                <p className="text-xs text-muted">Documents are stored in a private bucket. Only you and admins can access them.</p>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setStep(2)} className="rounded-full border border-line bg-surface-2 px-5 py-2.5 font-bold" disabled={locked}>Back</button>
                  <button onClick={submit} disabled={busy || locked || !canNext1() || (!front && !paths.front)} className="rounded-full bg-accent px-5 py-2.5 font-bold text-accent-ink disabled:opacity-60">
                    {busy ? "Submitting..." : status === "rejected" ? "Resubmit KYC" : status === "pending" ? "Update submission" : "Submit KYC"}
                  </button>
                </div>
              </div>
            )}

            {message && <p className="mt-4 text-sm">{message}</p>}
          </section>
        </div>
      )}
    </AppShell>
  );
}
