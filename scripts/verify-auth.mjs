// Verifies Supabase connectivity, bcrypt, sessions, rate limiting and logout.
// Uses a throw-away random password injected via process env; .env.local is not modified.
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd());
const PORT = 3100, BASE = `http://localhost:${PORT}`;
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed++; };

// 1. Supabase
const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
  headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
});
check(`Supabase reachable and key accepted (HTTP ${r.status})`, r.status === 200);

// 2. Stored hash format (never printed)
const h = process.env.ADMIN_PASSWORD_HASH || "";
if (!h) console.log("SKIP  ADMIN_PASSWORD_HASH not set yet (run: npm run admin:password)");
else check("ADMIN_PASSWORD_HASH in .env.local loads as a valid bcrypt hash", /^\$2[aby]\$\d\d\$.{53}$/.test(h));
check("ADMIN_SESSION_SECRET is >= 32 bytes", (process.env.ADMIN_SESSION_SECRET || "").length >= 64);

// 3. bcrypt
const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 12);
check("bcrypt accepts correct password", await bcrypt.compare(pw, hash));
check("bcrypt rejects wrong password", !(await bcrypt.compare(pw + "x", hash)));

// 4. HTTP flow against a dev server using the temporary hash
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], {
  stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify" },
});
try {
  for (let i = 0; i < 60; i++) { try { await fetch(BASE + "/login"); break; } catch { await new Promise(r => setTimeout(r, 1000)); } }
  const email = process.env.ADMIN_EMAIL;
  const post = (path, body, cookie) => fetch(BASE + path, { method: "POST", redirect: "manual",
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

  let res = await fetch(BASE + "/", { redirect: "manual" });
  check("unauthenticated page redirects to /login", res.status >= 300 && res.status < 400 && res.headers.get("location")?.includes("/login"));
  res = await fetch(BASE + "/api/auth/session", { redirect: "manual" });
  check("unauthenticated API returns 401", res.status === 401);

  res = await post("/api/auth/login", { email, password: "wrong-password" });
  check("wrong password rejected (401)", res.status === 401);

  res = await post("/api/auth/login", { email, password: pw });
  const setCookie = res.headers.get("set-cookie") || "";
  check("correct login succeeds (200)", res.status === 200);
  check("cookie is HttpOnly + SameSite=lax", /HttpOnly/i.test(setCookie) && /SameSite=lax/i.test(setCookie));
  const cookie = setCookie.split(";")[0];

  res = await fetch(BASE + "/api/auth/session", { headers: { cookie } });
  check("session valid with cookie", (await res.json()).authenticated === true);
  res = await fetch(BASE + "/dashboard", { headers: { cookie }, redirect: "manual" });
  check("protected page loads with cookie (200)", res.status === 200);
  res = await fetch(BASE + "/api/auth/session", { headers: { cookie: cookie.slice(0, -3) + "abc" }, redirect: "manual" });
  check("tampered cookie rejected", res.status === 401);

  res = await fetch(BASE + "/api/health/database", { redirect: "manual" });
  check("DB health endpoint blocked without session (401)", res.status === 401);
  res = await fetch(BASE + "/api/health/database", { headers: { cookie } });
  const db = await res.json();
  if (!process.env.SUPABASE_SECRET_KEY) console.log("SKIP  DB health (SUPABASE_SECRET_KEY not set) ->", JSON.stringify(db));
  else check("DB health with session: business_settings accessible " + JSON.stringify(db), res.status === 200 && db.ok === true);

  res = await post("/api/auth/logout", {}, cookie);
  check("logout clears cookie", /moongil_admin=;/.test(res.headers.get("set-cookie") || "") && /Max-Age=0/i.test(res.headers.get("set-cookie") || ""));

  let last;
  for (let i = 0; i < 6; i++) last = await post("/api/auth/login", { email: "other@example.com", password: "x" });
  check("rate limit returns 429 after repeated failures", last.status === 429 && !!last.headers.get("retry-after"));
} finally {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  else server.kill();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
