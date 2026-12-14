"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AccountMenu() {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    const client = supabase();
    if (!client) return;
    // Fires once on load and again on every sign in or sign out.
    const { data } = client.auth.onAuthStateChange((_event, session) => setEmail(session?.user.email ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  const style = "rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs";
  if (!email) return <Link href="/login" className={style}>Sign in</Link>;
  return (
    <button onClick={() => supabase()?.auth.signOut()} title={`Signed in as ${email}`} className={style}>Sign out</button>
  );
}
