import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "./session";

export class AuthError extends Error {
  constructor() { super("Unauthorized"); this.status = 401; }
}

export async function getAdminSession() {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

/** Throws AuthError unless a valid admin session exists. Call before any DB write. */
export async function requireAdmin() {
  const session = await getAdminSession();
  if (!session) throw new AuthError();
  return session;
}

/** Wrap an API route handler so it only runs for the signed-in admin. */
export function withAdmin(handler) {
  return async (request, ctx) => {
    try {
      await requireAdmin();
    } catch {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return handler(request, ctx);
  };
}

/** Basic CSRF defence for cookie-authenticated POSTs: Origin must match Host. */
export function isSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser clients; the cookie is SameSite=Lax anyway
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}
