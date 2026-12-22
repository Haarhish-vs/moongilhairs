import { NextResponse } from "next/server";
import { jwtVerify } from "jose";

const COOKIE = "moongil_admin";
const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/auth/logout"];

async function isAuthenticated(request) {
  const token = request.cookies.get(COOKIE)?.value;
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!token || !secret || secret.length < 32) return false;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] });
    return payload.role === "admin";
  } catch {
    return false;
  }
}

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  const authed = await isAuthenticated(request);

  if (PUBLIC_PATHS.includes(pathname)) {
    if (pathname === "/login" && authed) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }
  if (authed) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // Everything except Next internals and the public PWA assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|logo.png|icons/).*)"],
};
