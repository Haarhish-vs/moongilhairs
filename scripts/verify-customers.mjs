// End-to-end checks for customer management against the real Supabase project and a local dev server.
// Creates clearly-marked test rows ("ZZ-TEST …") and ALWAYS deletes exactly those rows afterwards.
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const email = process.env.ADMIN_EMAIL;
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST " + crypto.randomBytes(3).toString("hex");

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const created = { customers: [], orders: [], invoices: [] };

function start(extraEnv = {}) {
  return spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], {
    stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extraEnv },
  });
}
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise(r => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}

async function cleanup() {
  if (created.invoices.length) await db.from("invoices").delete().in("id", created.invoices);
  if (created.orders.length) await db.from("orders").delete().in("id", created.orders);
  if (created.customers.length) await db.from("customers").delete().in("id", created.customers);
}

let server = start();
try {
  await ready();
  const cookie = await login();
  const api = (path, { method = "GET", body, headers = {}, auth = true, raw } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined || raw ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const json = async (res) => res.json();

  const baseline = (await db.from("customers").select("id", { count: "exact", head: true })).count;
  console.log(`Existing customers in Supabase: ${baseline}`);

  // --- unauthorized ---
  const fakeId = crypto.randomUUID();
  const unauth = await Promise.all([
    api("/api/customers", { auth: false }), api("/api/customers", { method: "POST", body: { name: "x", phone: "123456" }, auth: false }),
    api(`/api/customers/${fakeId}`, { auth: false }), api(`/api/customers/${fakeId}`, { method: "PATCH", body: { name: "x" }, auth: false }),
  ]);
  check("unauthorized API access blocked (401 on all 4 endpoints)", unauth.every((r) => r.status === 401), unauth.map((r) => r.status).join(","));
  let r = await fetch(BASE + "/customers", { redirect: "manual" });
  check("unauthenticated /customers page redirects to /login", r.status >= 300 && r.status < 400 && r.headers.get("location")?.includes("/login"));

  // --- list existing ---
  r = await api("/api/customers?pageSize=50"); let j = await json(r);
  check("1/2 list loads existing customers from Supabase; total matches DB", r.status === 200 && j.ok && j.data.total === baseline, `total=${j.data?.total}`);

  // --- validation ---
  r = await api("/api/customers", { method: "POST", body: {} }); j = await json(r);
  check("7 missing required fields rejected with field errors", r.status === 400 && j.error.fields.name && j.error.fields.phone, JSON.stringify(j.error?.fields));
  r = await api("/api/customers", { method: "POST", body: { name: TAG, phone: "+1 555 010 0101", email: "not-an-email" } }); j = await json(r);
  check("8 invalid email rejected", r.status === 400 && !!j.error.fields.email, j.error?.fields?.email);
  r = await api("/api/customers", { method: "POST", body: { name: TAG, phone: "abc" } }); j = await json(r);
  check("invalid phone rejected", r.status === 400 && !!j.error.fields.phone);
  r = await api("/api/customers", { method: "POST", body: { name: "   ", phone: "   " } });
  check("whitespace-only required fields rejected", r.status === 400);
  r = await api("/api/customers", { method: "POST", body: { name: TAG, phone: "12345678", id: crypto.randomUUID() } });
  check("unknown fields (e.g. client-supplied id) rejected", r.status === 400);
  r = await api("/api/customers", { method: "POST", raw: "{not json" });
  check("malformed JSON rejected (400)", r.status === 400);
  r = await api("/api/customers", { method: "POST", headers: { Origin: "https://evil.example" }, body: { name: TAG, phone: "12345678" } });
  check("cross-origin write rejected (403)", r.status === 403);

  // --- create ---
  const input = { name: `  ${TAG} Alpha  `, phone: " +91 78714 28829 ", email: ` ${TAG.replace(/ /g, "")}@Example.com `, address: "1 Test Street", country: "India", notes: "automated test row" };
  r = await api("/api/customers", { method: "POST", body: input }); j = await json(r);
  const c1 = j.data; created.customers.push(c1?.id);
  const row1 = (await db.from("customers").select("*").eq("id", c1.id).single()).data;
  check("6 valid customer created (201), trimmed, saved in Supabase", r.status === 201 && row1.name === `${TAG} Alpha` && row1.phone === "+91 78714 28829" && row1.email === `${TAG.replace(/ /g, "")}@Example.com`.trim());
  check("uuid + created_at + updated_at set by database", /^[0-9a-f-]{36}$/.test(row1.id) && !!row1.created_at && !!row1.updated_at);

  // --- duplicate submission ---
  const key = crypto.randomUUID();
  const dupBody = { name: `${TAG} Dup`, phone: "55501234567" };
  const [a, b, c] = await Promise.all([1, 2, 3].map(() => api("/api/customers", { method: "POST", body: dupBody, headers: { "Idempotency-Key": key } }).then(json)));
  const again = await json(await api("/api/customers", { method: "POST", body: dupBody, headers: { "Idempotency-Key": key } }));
  [a, b, c, again].forEach((x) => x.data?.id && created.customers.push(x.data.id));
  const dupRows = (await db.from("customers").select("id").eq("name", `${TAG} Dup`)).data.length;
  check("9 duplicate/concurrent submissions create exactly one row", a.data.id === b.data.id && b.data.id === c.data.id && again.data.id === a.data.id && dupRows === 1, `rows=${dupRows}`);

  // --- search ---
  const search = async (q) => (await json(await api(`/api/customers?q=${encodeURIComponent(q)}`))).data;
  let s = await search(`${TAG} alpha`);
  check("3 search by name (case-insensitive)", s.total === 1 && s.customers[0].id === c1.id);
  s = await search("78714 28829");
  check("4 search by phone", s.customers.some((x) => x.id === c1.id));
  s = await search(TAG.replace(/ /g, "").toLowerCase() + "@example");
  check("5 search by email", s.total === 1 && s.customers[0].id === c1.id);
  s = await search(`${TAG} nothing-matches-this`);
  check("search with no match returns empty list", s.total === 0 && s.customers.length === 0);
  r = await api(`/api/customers?q=${encodeURIComponent("a,b)(%*\\\"")}`);
  check("special characters in search are safe (200)", r.status === 200);
  s = (await json(await api(`/api/customers?q=${encodeURIComponent(TAG)}&pageSize=1&page=2`))).data;
  const p1 = (await json(await api(`/api/customers?q=${encodeURIComponent(TAG)}&pageSize=1&page=1`))).data;
  check("pagination: 2 matches -> 2 pages, different rows per page", s.total === 2 && s.totalPages === 2 && s.page === 2 && s.customers.length === 1 && p1.customers.length === 1 && p1.customers[0].id !== s.customers[0].id);
  r = await api("/api/customers?pageSize=500"); check("pageSize limit enforced (400)", r.status === 400);

  // --- detail + order history ---
  r = await api(`/api/customers/${c1.id}`); j = await json(r);
  check("10 customer detail loads with empty order history", r.status === 200 && j.data.customer.id === c1.id && j.data.orders.length === 0);
  const ordRes = await db.from("orders").insert({ order_number: `${TAG.replace(/ /g, "")}-1`, customer_id: c1.id, order_date: "2026-12-20", status: "pending" }).select().single();
  if (ordRes.error) console.log("ORDER INSERT ERROR", ordRes.error.message);
  const ord = ordRes.data;
  created.orders.push(ord?.id);
  const inv = (await db.from("invoices").insert({ invoice_number: `${TAG.replace(/ /g, "")}-I1`, order_id: ord.id, issue_date: "2026-12-20", currency: "USD", subtotal_usd: 100, shipping_usd: 20.5, total_usd: 120.5, amount_paid_usd: 0, balance_due_usd: 120.5, status: "unpaid" }).select().single());
  if (inv.data) created.invoices.push(inv.data.id);
  j = await json(await api(`/api/customers/${c1.id}`));
  if (!j.data) console.log("DEBUG", JSON.stringify(j), ord && ord.id);
  check("13 order history shows order number/date/status/invoice total", j.data.orders.length === 1 && j.data.orders[0].orderNumber === ord.order_number && j.data.orders[0].status === "pending" && j.data.orders[0].orderDate === "2026-12-20" && j.data.orders[0].invoiceTotal === 120.5, JSON.stringify(j.data.orders[0] ?? inv.error?.message));

  // --- not found ---
  r = await api(`/api/customers/${fakeId}`); j = await json(r);
  check("14 non-existent customer id -> 404", r.status === 404 && j.error.code === "NOT_FOUND");
  r = await api("/api/customers/not-a-uuid"); check("malformed id -> 404", r.status === 404);
  r = await api(`/api/customers/${fakeId}`, { method: "PATCH", body: { name: "x y" } }); check("PATCH unknown id -> 404", r.status === 404);

  // --- edit ---
  await new Promise((res) => setTimeout(res, 1100));
  r = await api(`/api/customers/${c1.id}`, { method: "PATCH", body: { email: `new-${TAG.replace(/ /g, "")}@example.com`, country: "  Sri Lanka " } }); j = await json(r);
  const row2 = (await db.from("customers").select("*").eq("id", c1.id).single()).data;
  check("11/12 edit saved in Supabase; untouched fields preserved", r.status === 200 && row2.email.startsWith("new-") && row2.country === "Sri Lanka" && row2.name === row1.name && row2.phone === row1.phone && row2.address === row1.address && row2.notes === row1.notes);
  check("updated_at advanced, created_at unchanged", new Date(row2.updated_at) > new Date(row1.updated_at) && row2.created_at === row1.created_at);
  r = await api(`/api/customers/${c1.id}`, { method: "PATCH", body: { name: "   " } });
  check("edit cannot blank the required name", r.status === 400);
  r = await api(`/api/customers/${c1.id}`, { method: "PATCH", body: {} });
  check("empty PATCH rejected", r.status === 400);
  r = await api(`/api/customers/${c1.id}`, { method: "PATCH", body: { notes: "" } });
  const row3 = (await db.from("customers").select("notes,name").eq("id", c1.id).single()).data;
  check("explicitly clearing an optional field stores null", r.status === 200 && row3.notes === null && row3.name === row1.name);
  j = await json(await api("/api/customers?pageSize=50"));
  check("dashboard customer count reflects new rows", (await json(await api("/api/dashboard?range=all"))).overview.customers === (await db.from("customers").select("id", { count: "exact", head: true })).count);

  // --- pages ---
  for (const p of ["/customers", "/customers/new", `/customers/${c1.id}`, `/customers/${c1.id}/edit`]) {
    r = await api(p); check(`page ${p.replace(c1.id, "[id]")} loads (200)`, r.status === 200);
  }
  r = await api("/clients"); check("legacy /clients redirects to /customers", r.status >= 300 && r.status < 400 && r.headers.get("location")?.includes("/customers"));
  r = await api("/api/customers?pageSize=50"); const text = await r.text();
  check("responses contain no secrets", !/sb_secret|service_role|ADMIN_SESSION/i.test(text));

  // --- database failure ---
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const cookieB = await login();
  r = await fetch(BASE + "/api/customers", { headers: { cookie: cookieB } }); const body = await r.text();
  check("database failure returns safe 503", r.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT/i.test(body), body);
} catch (e) {
  console.log("FAIL  unexpected error:", e.message); failed++;
} finally {
  await cleanup();
  stop(server);
  const left = (await db.from("customers").select("id", { count: "exact", head: true }).ilike("name", `${TAG}%`)).count;
  const leftOrders = (await db.from("orders").select("id", { count: "exact", head: true }).like("order_number", `${TAG.replace(/ /g, "")}%`)).count;
  check("cleanup: all test rows removed", left === 0 && leftOrders === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll customer checks passed");
process.exit(failed ? 1 : 0);
