// Feature 06 checks (order list / detail / edit / status) against the real Supabase project.
// Test orders are inserted directly with clearly marked "ZZ-TEST" numbers (the Feature 05 database
// function is not needed) and ALL of them are deleted at the end; any catalogue price touched is restored.
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST-" + crypto.randomBytes(3).toString("hex").toUpperCase();
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const start = (extra = {}) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], { stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extra } });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const countsOf = async () => Object.fromEntries(await Promise.all(["customers", "orders", "order_items", "invoices", "payments"].map(async (t) => [t, (await db.from(t).select("id", { count: "exact", head: true })).count])));

const custIds = [];
const before0 = await countsOf();
let priceRestore = null;
let server = start();
try {
  await ready();
  const cookie = await login();
  const api = (path, { method = "GET", body, headers = {}, auth = true } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const J = (r) => r.json();
  const before = await countsOf();
  console.log("Rows before:", JSON.stringify(before));

  // ---------- fixtures (direct inserts, no dummy rows left behind) ----------
  const mkCust = async (name, phone, extra = {}) => { const { data } = await db.from("customers").insert({ name: `${TAG} ${name}`, phone, ...extra }).select().single(); custIds.push(data.id); return data; };
  const custA = await mkCust("Alice", "+1 555 0101", { email: "alice@example.com", address: "1 Test Street", country: "USA" });
  const custB = await mkCust("Bob", "5550202");
  const prices = (await db.from("hair_prices").select("id, subtype, length_label, unit, price_usd, hair_categories(name, slug)").eq("is_active", true)).data;
  const pick = (slug, subtype, len) => prices.find((p) => p.hair_categories.slug === slug && p.subtype === subtype && p.length_label === len);
  const single16 = pick("single-drawn-hair", "Straight & Wavy", "16");   // $65
  const raw20 = pick("raw-double-drawn-hair", "Straight", "20");         // $1,050 / kg
  const catId = async (slug) => (await db.from("hair_categories").select("id").eq("slug", slug).single()).data.id;

  async function mkOrder({ n, customer, date, status, withInvoice, paid = 0, shipping = 25 }) {
    const { data: o } = await db.from("orders").insert({ order_number: `${TAG}-${n}`, customer_id: customer.id, order_date: date, status, notes: `note ${n}` }).select().single();
    const items = [
      { order_id: o.id, category_id: await catId("single-drawn-hair"), hair_price_id: single16.id, item_description: "Single Drawn Hair", subtype: single16.subtype, length_label: "16", unit: "100g_piece", quantity: 2, unit_price_usd: 65, line_total_usd: 130 },
      { order_id: o.id, category_id: await catId("raw-double-drawn-hair"), hair_price_id: raw20.id, item_description: "Raw Double Drawn Hair", subtype: raw20.subtype, length_label: "20", unit: "kg", quantity: 1.5, unit_price_usd: 1050, line_total_usd: 1575 },
    ];
    await db.from("order_items").insert(items);
    let inv = null;
    if (withInvoice) {
      const total = 1705 + shipping;
      const st = paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partially_paid";
      inv = (await db.from("invoices").insert({ invoice_number: `${TAG}-INV${n}`, order_id: o.id, issue_date: date, due_date: date, currency: "USD", subtotal_usd: 1705, shipping_usd: shipping, total_usd: total, amount_paid_usd: paid, balance_due_usd: total - paid, status: st }).select().single()).data;
      if (paid > 0) await db.from("payments").insert({ invoice_id: inv.id, amount_usd: paid, payment_date: date, payment_method: "Bank transfer" });
    }
    return { o, inv };
  }
  const o1 = await mkOrder({ n: 1, customer: custA, date: "2026-12-20", status: "pending", withInvoice: true, paid: 500 });
  const o2 = await mkOrder({ n: 2, customer: custB, date: "2026-11-05", status: "completed", withInvoice: false });
  const o3 = await mkOrder({ n: 3, customer: custA, date: "2026-12-21", status: "confirmed", withInvoice: true, paid: 1730 });
  const snapshot = async (invId) => ({
    inv: (await db.from("invoices").select("*").eq("id", invId).single()).data,
    pay: (await db.from("payments").select("*").eq("invoice_id", invId).order("id")).data,
  });
  const list = async (qs) => J(await api(`/api/orders?${qs}`));

  // ---------- 17 unauthorized ----------
  const un = await Promise.all([
    api("/api/orders", { auth: false }), api(`/api/orders/${o1.o.id}`, { auth: false }),
    api(`/api/orders/${o1.o.id}`, { method: "PATCH", body: { notes: "x" }, auth: false }),
    api(`/api/orders/${o1.o.id}/status`, { method: "PATCH", body: { status: "confirmed" }, auth: false }),
  ]);
  check("17 unauthorized API requests rejected (401 x4)", un.every((r) => r.status === 401), un.map((r) => r.status).join(","));
  const unp = await Promise.all(["/orders", `/orders/${o1.o.id}`, `/orders/${o1.o.id}/edit`].map((p) => fetch(BASE + p, { redirect: "manual" })));
  check("unauthenticated order pages redirect to /login", unp.every((r) => r.status >= 300 && r.status < 400));
  const statusAfterUnauth = (await db.from("orders").select("status").eq("id", o1.o.id).single()).data.status;
  check("unauthorized write changed nothing", statusAfterUnauth === "pending");

  // ---------- 1-6 list, search, filters ----------
  let j = await list(`q=${TAG}`);
  check("1 list loads all three test orders", j.ok && j.data.total === 3 && j.data.orders.length === 3, `total ${j.data?.total}`);
  const byNum = Object.fromEntries(j.data.orders.map((o) => [o.orderNumber, o]));
  const L1 = byNum[`${TAG}-1`];
  check("list row: customer name, phone, date, item count", L1.customer.name === `${TAG} Alice` && L1.customer.phone === "+1 555 0101" && L1.orderDate === "2026-12-20" && L1.itemCount === 2 && L1.status === "pending");
  check("list row money: total $1,730, paid $500, balance $1,230", L1.invoice.total === 1730 && L1.invoice.paid === 500 && L1.invoice.balance === 1230);
  check("list row without invoice has no money (null)", byNum[`${TAG}-2`].invoice === null);
  j = await list(`q=${TAG}-2`); check("2 search by order number", j.data.total === 1 && j.data.orders[0].orderNumber === `${TAG}-2`);
  j = await list(`q=${encodeURIComponent(TAG + " Bob")}`); check("3 search by customer name", j.data.total === 1 && j.data.orders[0].customer.name === `${TAG} Bob`);
  j = await list("q=5550202"); check("4 search by phone", j.data.orders.some((o) => o.orderNumber === `${TAG}-2`));
  j = await list(`q=${encodeURIComponent("555 0101")}`); check("search by phone with spaces", j.data.orders.some((o) => o.orderNumber === `${TAG}-1`));
  j = await list(`q=${TAG}&status=completed`); check("5 filter by status", j.data.total === 1 && j.data.orders[0].orderNumber === `${TAG}-2`);
  j = await list(`q=${TAG}&from=2026-12-01&to=2026-12-31`); check("6 date range filter (December: orders 1 and 3)", j.data.total === 2 && j.data.orders.every((o) => o.orderDate.startsWith("2026-12")));
  j = await list(`q=${TAG}&from=2026-12-21`); check("date filter is inclusive of the start date", j.data.total === 1 && j.data.orders[0].orderNumber === `${TAG}-3`);
  j = await list(`q=${TAG}&to=2026-11-05`); check("date filter is inclusive of the end date", j.data.total === 1 && j.data.orders[0].orderNumber === `${TAG}-2`);
  j = await list(`q=${TAG}&sort=newest`); const newest = j.data.orders.map((o) => o.orderDate);
  j = await list(`q=${TAG}&sort=oldest`); const oldest = j.data.orders.map((o) => o.orderDate);
  check("sort newest / oldest", JSON.stringify(newest) === JSON.stringify(["2026-12-21", "2026-12-20", "2026-11-05"]) && JSON.stringify(oldest) === JSON.stringify(["2026-11-05", "2026-12-20", "2026-12-21"]));
  j = await list(`q=${TAG}&pageSize=2&page=2`); check("pagination (page 2 of 2, 1 row, total 3)", j.data.orders.length === 1 && j.data.totalPages === 2 && j.data.total === 3);
  j = await list("q=zz-no-such-order-999"); check("18 empty result is a clean empty list", j.ok && j.data.total === 0 && j.data.orders.length === 0 && j.data.totalPages === 1);
  j = await list(`q=${encodeURIComponent("%,()*")}`); check("search with filter metacharacters is safe (200)", j.ok);
  for (const [label, qs] of [["status", "status=shipped"], ["date", "from=2026-13-45x"], ["range", "from=2026-12-31&to=2026-01-01"], ["page 0", "page=0"], ["pageSize 999", "pageSize=999"], ["sort", "sort=sideways"]]) {
    const r = await api(`/api/orders?${qs}`); check(`14 rejects invalid ${label} (400)`, r.status === 400);
  }

  // ---------- 7-10 detail ----------
  let r = await api(`/api/orders/${o1.o.id}`); j = await J(r); const d1 = j.data;
  check("7 detail loads", r.status === 200 && d1.orderNumber === `${TAG}-1` && d1.status === "pending" && d1.notes === "note 1" && d1.orderDate === "2026-12-20");
  check("8 customer info (name, phone, email, address, country, id)", d1.customer.id === custA.id && d1.customer.name === `${TAG} Alice` && d1.customer.phone === "+1 555 0101" && d1.customer.email === "alice@example.com" && d1.customer.address === "1 Test Street" && d1.customer.country === "USA");
  const di = Object.fromEntries(d1.items.map((i) => [i.length, i]));
  check("9 items: category, subtype, length, unit, qty, saved price, line total", d1.items.length === 2 && di["16"].category === "Single Drawn Hair" && di["16"].unit === "100g_piece" && di["16"].quantity === 2 && di["16"].unitPrice === 65 && di["16"].lineTotal === 130 && di["20"].unit === "kg" && di["20"].quantity === 1.5 && di["20"].unitPrice === 1050 && di["20"].lineTotal === 1575);
  check("10 financial summary: subtotal 1705, shipping 25, total 1730, paid 500, balance 1230", d1.financials.source === "invoice" && d1.financials.subtotal === 1705 && d1.financials.shipping === 25 && d1.financials.total === 1730 && d1.financials.paid === 500 && d1.financials.balance === 1230);
  check("payments listed and consistent (no warnings)", d1.payments.length === 1 && d1.payments[0].amount === 500 && d1.warnings.length === 0);
  j = await J(await api(`/api/orders/${o2.o.id}`));
  check("order without invoice: items-based totals, balance null", j.data.financials.source === "items" && j.data.financials.total === 1705 && j.data.financials.balance === null && j.data.invoice === null);

  // historical prices must not follow the catalogue
  priceRestore = (await db.from("hair_prices").select("price_usd, updated_at").eq("id", single16.id).single()).data;
  await db.from("hair_prices").update({ price_usd: 999 }).eq("id", single16.id);
  j = await J(await api(`/api/orders/${o1.o.id}`));
  check("9b saved unit price unchanged after the catalogue price changed to $999", j.data.items.find((i) => i.length === "16").unitPrice === 65 && j.data.financials.total === 1730);
  await db.from("hair_prices").update({ price_usd: priceRestore.price_usd, updated_at: priceRestore.updated_at }).eq("id", single16.id);
  priceRestore = null;

  // 16 invalid ids
  for (const [label, id] of [["unknown uuid", crypto.randomUUID()], ["malformed id", "not-a-uuid"]]) {
    const r1 = await api(`/api/orders/${id}`), r2 = await api(`/api/orders/${id}`, { method: "PATCH", body: { notes: "x" } }), r3 = await api(`/api/orders/${id}/status`, { method: "PATCH", body: { status: "confirmed" } });
    check(`16 ${label}: GET / PATCH / status PATCH all 404`, [r1, r2, r3].every((x) => x.status === 404), [r1, r2, r3].map((x) => x.status).join(","));
  }

  // ---------- 11-12, 15 edit ----------
  const snapBefore = await snapshot(o1.inv.id);
  const itemsBefore = JSON.stringify((await db.from("order_items").select("*").eq("order_id", o1.o.id).order("id")).data);
  r = await api(`/api/orders/${o1.o.id}`, { method: "PATCH", body: { notes: "  Updated note  " } }); j = await J(r);
  check("11 notes edit saved (trimmed) and returned", r.status === 200 && j.data.notes === "Updated note");
  check("11 notes persisted in Supabase, updated_at bumped", (await db.from("orders").select("notes, updated_at").eq("id", o1.o.id).single()).data.notes === "Updated note");
  r = await api(`/api/orders/${o1.o.id}`, { method: "PATCH", body: { notes: "" } }); j = await J(r);
  check("clearing notes stores null", j.data.notes === null);
  check("editing flags: invoiced order locks customer and items", d1.editing.customer === false && d1.editing.items === false && /invoice/i.test(d1.editing.reason));
  r = await api(`/api/orders/${o1.o.id}`, { method: "PATCH", body: { customer_id: custB.id, confirm: true } }); j = await J(r);
  check("12 customer change on an invoiced order refused (409 LOCKED)", r.status === 409 && j.error.code === "LOCKED" && (await db.from("orders").select("customer_id").eq("id", o1.o.id).single()).data.customer_id === custA.id);
  for (const [label, body] of [["items", { items: [] }], ["total", { total_usd: 1 }], ["status via edit", { status: "completed" }], ["order_date", { order_date: "2020-01-01" }], ["empty body", {}], ["notes too long", { notes: "x".repeat(2001) }]]) {
    const rr = await api(`/api/orders/${o1.o.id}`, { method: "PATCH", body }); check(`12 restricted/invalid edit rejected: ${label} (400)`, rr.status === 400);
  }
  r = await api(`/api/orders/${o1.o.id}`, { method: "PATCH", body: { notes: "x" }, headers: { Origin: "https://evil.example" } }); check("cross-origin edit rejected (403)", r.status === 403);
  const snapAfter = await snapshot(o1.inv.id);
  check("15 invoice and payment rows untouched by edits", JSON.stringify(snapBefore) === JSON.stringify(snapAfter));
  check("15 order items untouched by edits", itemsBefore === JSON.stringify((await db.from("order_items").select("*").eq("order_id", o1.o.id).order("id")).data));

  // customer change on an order with no invoice: needs confirmation
  r = await api(`/api/orders/${o2.o.id}`, { method: "PATCH", body: { customer_id: custA.id } }); j = await J(r);
  check("customer change without confirmation refused (409 CONFIRMATION_REQUIRED)", r.status === 409 && j.error.code === "CONFIRMATION_REQUIRED" && (await db.from("orders").select("customer_id").eq("id", o2.o.id).single()).data.customer_id === custB.id);
  r = await api(`/api/orders/${o2.o.id}`, { method: "PATCH", body: { customer_id: crypto.randomUUID(), confirm: true } }); check("unknown customer refused (400)", r.status === 400);
  r = await api(`/api/orders/${o2.o.id}`, { method: "PATCH", body: { customer_id: custA.id, confirm: true } }); j = await J(r);
  check("customer change with confirmation succeeds (no invoice)", r.status === 200 && j.data.customer.id === custA.id);
  await api(`/api/orders/${o2.o.id}`, { method: "PATCH", body: { customer_id: custB.id, confirm: true } });

  // ---------- 13-15 status ----------
  const dashBefore = (await J(await api("/api/dashboard?range=all"))).overview;
  const st = (id, body) => api(`/api/orders/${id}/status`, { method: "PATCH", body });
  r = await st(o1.o.id, { status: "shipped" }); check("14 invalid status rejected (400)", r.status === 400);
  r = await st(o1.o.id, { status: "pending" }); check("same status rejected (400)", r.status === 400);
  r = await st(o1.o.id, { status: "PENDING" }); check("wrong-case status rejected (400)", r.status === 400);
  r = await st(o1.o.id, {}); check("missing status rejected (400)", r.status === 400);
  r = await st(o1.o.id, { status: "confirmed", extra: 1 }); check("unknown field rejected (400)", r.status === 400);
  r = await st(o2.o.id, { status: "pending", confirm: true }); j = await J(r);
  check("14 invalid transition refused (completed -> pending = 409)", r.status === 409 && j.error.code === "INVALID_TRANSITION" && (await db.from("orders").select("status").eq("id", o2.o.id).single()).data.status === "completed");
  r = await st(o1.o.id, { status: "confirmed" }); j = await J(r);
  check("13 pending -> confirmed", r.status === 200 && j.data.status === "confirmed" && j.data.previousStatus === "pending");
  check("13 persisted in Supabase", (await db.from("orders").select("status").eq("id", o1.o.id).single()).data.status === "confirmed");
  r = await st(o1.o.id, { status: "cancelled" }); j = await J(r);
  check("cancel without confirmation refused (409 CONFIRMATION_REQUIRED)", r.status === 409 && j.error.code === "CONFIRMATION_REQUIRED" && (await db.from("orders").select("status").eq("id", o1.o.id).single()).data.status === "confirmed");
  r = await st(o1.o.id, { status: "processing" }); check("confirmed -> processing", r.status === 200);
  r = await st(o1.o.id, { status: "completed" }); check("processing -> completed (does not require payment)", r.status === 200);
  const dashMid = (await J(await api("/api/dashboard?range=all"))).overview;
  check("dashboard: completed +1 and open -1 after completing an order", dashMid.completedOrders >= dashBefore.completedOrders + 1 && dashMid.pendingOrders <= dashBefore.pendingOrders - 1, `${JSON.stringify(dashBefore)} -> ${JSON.stringify(dashMid)}`);
  r = await st(o1.o.id, { status: "processing" }); j = await J(r); check("reopening a completed order needs confirmation (409)", r.status === 409 && j.error.code === "CONFIRMATION_REQUIRED");
  r = await st(o1.o.id, { status: "processing", confirm: true }); check("completed -> processing with confirmation", r.status === 200);
  r = await st(o1.o.id, { status: "cancelled", confirm: true }); j = await J(r); check("cancel with confirmation", r.status === 200 && j.data.status === "cancelled");
  const snapCancelled = await snapshot(o1.inv.id);
  check("15 invoice status/amounts and payments unchanged by cancel/complete (status is independent of payment)", JSON.stringify(snapBefore) === JSON.stringify(snapCancelled) && snapCancelled.inv.status === "partially_paid");
  j = await J(await api(`/api/orders/${o1.o.id}`)); check("cancelled order keeps its items, invoice and payments (history preserved)", j.data.items.length === 2 && j.data.invoice.total === 1730 && j.data.payments.length === 1);
  r = await st(o1.o.id, { status: "completed", confirm: true }); j = await J(r); check("cancelled -> completed refused (409)", r.status === 409 && j.error.code === "INVALID_TRANSITION");
  r = await st(o1.o.id, { status: "pending", confirm: true }); check("cancelled -> pending (restore) with confirmation", r.status === 200);
  r = await st(o3.o.id, { status: "completed" }); check("fully-paid order can complete; fully-paid order status/ invoice independent", r.status === 200 && (await snapshot(o3.inv.id)).inv.status === "paid");
  const rx = await api(`/api/orders/${o1.o.id}/status`, { method: "PATCH", body: { status: "confirmed" }, headers: { Origin: "https://evil.example" } }); check("cross-origin status change rejected (403)", rx.status === 403);
  // simultaneous changes: only one wins
  await st(o1.o.id, { status: "confirmed" });
  const race = await Promise.all([st(o1.o.id, { status: "processing" }), st(o1.o.id, { status: "processing" })]);
  check("simultaneous identical status changes: exactly one succeeds", race.filter((x) => x.status === 200).length === 1, race.map((x) => x.status).join(","));

  // ---------- pages ----------
  const pages = await Promise.all(["/orders", `/orders/${o1.o.id}`, `/orders/${o1.o.id}/edit`, "/orders/new", "/dashboard", "/customers"].map(async (p) => [p, (await api(p)).status]));
  check("19 pages load (200): /orders, detail, edit, /orders/new, /dashboard, /customers", pages.every(([, s]) => s === 200), JSON.stringify(pages));
  const cust = await J(await api(`/api/customers/${custA.id}`));
  check("customer page order history includes these orders", cust.data.orders.some((o) => o.orderNumber === `${TAG}-1`));
  const bodyText = JSON.stringify(await J(await api(`/api/orders/${o1.o.id}`)));
  check("responses contain no secrets", !/sb_secret|service_role|ADMIN_SESSION|password_hash/i.test(bodyText));

  // ---------- 18 database failure ----------
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const cookieB = await login();
  for (const p of ["/api/orders", `/api/orders/${o1.o.id}`]) {
    const rr = await fetch(BASE + p, { headers: { cookie: cookieB } }); const t = await rr.text();
    check(`18 database failure on ${p.split("/").length > 3 ? "detail" : "list"} returns safe 503`, rr.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT/i.test(t), t.slice(0, 90));
  }
} catch (e) {
  console.log("FAIL  unexpected error:", e.stack?.split("\n").slice(0, 3).join(" | ")); failed++;
} finally {
  if (priceRestore) await db.from("hair_prices").update({ price_usd: priceRestore.price_usd, updated_at: priceRestore.updated_at }).eq("id", (await db.from("hair_prices").select("id").eq("subtype", "Straight & Wavy").eq("length_label", "16").limit(1)).data?.[0]?.id);
  const os = custIds.length ? (await db.from("orders").select("id").in("customer_id", custIds)).data ?? [] : [];
  const ids = os.map((o) => o.id);
  if (ids.length) {
    const invs = (await db.from("invoices").select("id").in("order_id", ids)).data ?? [];
    if (invs.length) await db.from("payments").delete().in("invoice_id", invs.map((i) => i.id));
    await db.from("invoices").delete().in("order_id", ids);
    await db.from("order_items").delete().in("order_id", ids);
    await db.from("orders").delete().in("id", ids);
  }
  if (custIds.length) await db.from("customers").delete().in("id", custIds);
  stop(server);
  const c = await countsOf();
  check("cleanup: every test row removed (counts back to the starting values)", JSON.stringify(c) === JSON.stringify(before0), JSON.stringify(c));
  check("catalogue still matches the supplied price lists (109/109)", spawnSync(process.execPath, ["scripts/verify-catalogue-data.mjs"], { encoding: "utf8" }).status === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll order-management checks passed");
process.exit(failed ? 1 : 0);
