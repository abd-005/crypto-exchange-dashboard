import { connection } from "next/server";

// Can the app reach the database? Reads only the public asset list.
export async function GET() {
  await connection(); // run on every request, never at build time
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return Response.json({ database: "not configured" }, { status: 503 });
  try {
    const res = await fetch(`${url}/rest/v1/assets?select=symbol`, { headers: { apikey: key }, cache: "no-store" });
    const body = await res.json();
    if (!res.ok) return Response.json({ database: "error", code: body.code }, { status: 503 });
    return Response.json({ database: "ok", assets: body.length });
  } catch (error) {
    console.error(error);
    return Response.json({ database: "unreachable" }, { status: 503 });
  }
}
