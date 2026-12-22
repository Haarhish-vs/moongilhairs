import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminCredentials } from "@/lib/auth/password";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { checkLimit, recordFailure, clearFailures } from "@/lib/auth/rate-limit";
import { isSameOrigin } from "@/lib/auth/guard";

const body = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) });

export async function POST(request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const keys = [`ip:${ip}`, `email:${parsed.data.email.toLowerCase()}`];
  for (const k of keys) {
    const { limited, retryAfter } = checkLimit(k);
    if (limited) {
      return NextResponse.json(
        { error: "Too many attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } }
      );
    }
  }

  let ok = false;
  try {
    ok = await verifyAdminCredentials(parsed.data.email, parsed.data.password);
  } catch (e) {
    console.error("[auth] login unavailable:", e?.message); // key names only, never values
    // Only variable NAMES are shown (never values), so a mis-set deployment can be fixed from this message.
    const names = Array.isArray(e?.keys) && e.keys.length ? ` Check these environment variables: ${e.keys.join(", ")}.` : "";
    return NextResponse.json({ error: `Server is not configured.${names}` }, { status: 503 });
  }

  if (!ok) {
    keys.forEach(recordFailure);
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  keys.forEach(clearFailures);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(parsed.data.email.toLowerCase()), sessionCookieOptions);
  return res;
}
