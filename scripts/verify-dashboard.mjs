// Integration checks for the dashboard against the real Supabase project (read-only) and a local dev server.
// Uses a throw-away admin password via process env; .env.local is not modified.
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { getRange } from "../src/lib/dashboard/dates.js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const email = process.env.ADMIN_EMAIL;
const tz = process.env.BUSINESS_TIMEZONE || "Asia/Kolkata";

function start(port, extraEnv = {}) {
  return spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(port)], {
    stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extraEnv },
  });
}
function stop(p) { spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" }); }
async function ready(base) {
  for (let i = 0; i < 90; i++) { try { await fetch(base + "/login"); return; } catch { await new Promise(r => setTimeout(r, 1000)); } }
}
async function login(base) {
  const res = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}

// ---- independent ground truth straight from Supabase ----
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const all = async (t, cols) => (await db.from(t).select(cols)).data ?? [];
const [customers, orders, invoices, payments] = await Promise.all([
  all("customers", "id"), all("orders", "id,status,order_date"),
  all("invoices", "id,status,issue_date,total_usd,amount_paid_usd,balance_due_usd"), all("payments", "id"),
]);
const inR = (d, r) => !r.from || (d >= r.from && d <= r.to);
const live = invoices.filter((i) => !/^cancel/i.test(i.status));
const sum = (rows, f) => Math.round(rows.reduce((t, r) => t + Number(r[f]) * 100, 0)) / 100;
console.log(`Ground truth: ${customers.length} customers, ${orders.length} orders, ${invoices.length} invoices, ${payments.length} payments`);

let A = start(3100);
const baseA = "http://localhost:3100", baseB = baseA;
try {
  await ready(baseA);

  // 1-2. auth gating
  let res = await fetch(baseA + "/dashboard", { redirect: "manual" });
  check("unauthenticated /dashboard redirects to /login", res.status >= 300 && res.status < 400 && res.headers.get("location")?.includes("/login"));
  res = await fetch(baseA + "/api/dashboard?range=all", { redirect: "manual" });
  check("unauthenticated /api/dashboard returns 401", res.status === 401);

  const cookie = await login(baseA);
  const get = (path) => fetch(baseA + path, { headers: { cookie }, redirect: "manual" });

  // 1. loads after auth
  res = await get("/dashboard");
  const html = await res.text();
  check("dashboard loads after authentication (200, MOONGILHAIRS)", res.status === 200 && html.includes("MOONGILHAIRS"));
  res = await get("/api/dashboard?range=bogus");
  check("invalid filter rejected (400)", res.status === 400);

  // 3-11. data vs ground truth, every filter
  for (const range of ["today", "week", "month", "all"]) {
    res = await get(`/api/dashboard?range=${range}`);
    const d = await res.json();
    const r = getRange(range, new Date(), tz);
    const inPeriod = orders.filter((o) => inR(o.order_date, r));
    const m = getRange("month", new Date(), tz);
    const monthInv = live.filter((i) => inR(i.issue_date, m));
    check(`[${range}] 200 + counts match Supabase`,
      res.status === 200 &&
      d.overview.customers === customers.length &&
      d.overview.orders === inPeriod.length &&
      d.overview.pendingOrders === inPeriod.filter((o) => ["pending", "confirmed", "processing"].includes(o.status)).length &&
      d.overview.completedOrders === inPeriod.filter((o) => o.status === "completed").length,
      JSON.stringify(d.overview));
    check(`[${range}] financials match Supabase (cancelled excluded)`,
      d.financial.allTime.invoiced === sum(live, "total_usd") &&
      d.financial.allTime.received === sum(live, "amount_paid_usd") &&
      d.financial.allTime.outstanding === sum(live, "balance_due_usd") &&
      d.financial.thisMonth.invoiced === sum(monthInv, "total_usd"));
    check(`[${range}] recent orders <= 5 and consistent`, d.recentOrders.length === Math.min(5, inPeriod.length));
    if (range === "all") check("response has no secrets/internal fields", !/sb_secret|service_role|apikey/i.test(JSON.stringify(d)));
  }

  // 12. logout
  res = await fetch(baseA + "/api/auth/logout", { method: "POST", headers: { cookie } });
  check("logout clears the session cookie", /Max-Age=0/i.test(res.headers.get("set-cookie") || ""));

  // 11. database failure handling: restart the server with an invalid secret key
  stop(A); await new Promise((r) => setTimeout(r, 4000));
  A = start(3100, { SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" });
  await ready(baseB);
  const cookieB = await login(baseB);
  res = await fetch(baseB + "/api/dashboard?range=all", { headers: { cookie: cookieB } });
  const body = await res.text();
  check("database failure returns safe 503", res.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT/i.test(body), body);
} finally {
  stop(A);
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll dashboard checks passed");
process.exit(failed ? 1 : 0);
