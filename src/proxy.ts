import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";

// Cheap, best-effort throttling for public API reads and auth page submissions.
// Money-moving operations are Supabase RPCs protected by RLS; see README.
const LIMITS: { match: RegExp; scope: string; limit: number }[] = [
  { match: /^\/api\/market-price$/, scope: "market-price", limit: 120 },
  { match: /^\/api\/markets\/(depth|klines|sparklines)$/, scope: "market-detail", limit: 60 },
  { match: /^\/api\/sentiment$/, scope: "sentiment", limit: 30 },
  { match: /^\/api\//, scope: "api", limit: 60 },
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const rule = pathname === "/api/health" ? null : pathname === "/login"
    ? (request.method === "POST" ? { scope: "login", limit: 10 } : null)
    : LIMITS.find((r) => r.match.test(pathname));

  if (!rule) return NextResponse.next();

  const result = rateLimit(request, rule.scope, rule.limit);
  if (result.allowed) {
    const response = NextResponse.next();
    for (const [key, value] of Object.entries(result.headers)) response.headers.set(key, value);
    return response;
  }

  const response = NextResponse.json(
    { error: "Too many requests. Try again shortly." },
    { status: 429, headers: { "Retry-After": String(result.retryAfter), ...result.headers } },
  );
  return response;
}

export const config = {
  matcher: ["/api/:path*", "/login"],
};
