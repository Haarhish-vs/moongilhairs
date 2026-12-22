// End-to-end checks for order creation against the real Supabase project and a local dev server.
//  Phase A (always): auth, validation, catalogue-driven options, price/quantity rules, nothing saved on failure.
//  Phase B (only if the create_order_with_invoice database function is installed): full save, items, invoice,
//          payment, snapshots, duplicates, concurrency, atomic rollback.
// Test rows are marked "ZZ-TEST" and deleted at the end; any price it touches is restored exactly.
// NOTE: Phase B consumes order/invoice sequence numbers (sequences never roll back) — reset them afterwards.
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const skip = (name) => console.log(`SKIP  ${name}`);

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const email = process.env.ADMIN_EMAIL;
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST " + crypto.randomBytes(3).toString("hex");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const start = (extraEnv = {}) =>
  spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], {
    stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extraEnv },
  });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const counts = async () => Object.fromEntries(await Promise.all(["orders", "order_items", "invoices", "payments"].map(async (t) => [t, (await db.from(t).select("id", { count: "exact", head: true })).count])));

let customerId = null;
let restorePrice = null;
const orderIds = new Set();
let server = start();

try {
  await ready();
  const cookie = await login();
  const api = (path, { method = "GET", body, headers = {}, auth = true } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = (r) => r.json();

  const before = await counts();
  console.log("Rows before:", JSON.stringify(before));

  // ---------- A. auth ----------
  const un = await Promise.all([
    api("/api/orders/price-options", { auth: false }), api("/api/orders/customers", { auth: false }),
    api("/api/orders", { method: "POST", body: {}, auth: false }),
  ]);
  check("21 unauthorized API requests rejected (401 x3)", un.every((r) => r.status === 401), un.map((r) => r.status).join(","));
  let r = await fetch(BASE + "/orders/new", { redirect: "manual" });
  check("unauthenticated /orders/new redirects to /login", r.status >= 300 && r.status < 400);

  // ---------- A. price options come from Supabase ----------
  r = await api("/api/orders/price-options"); let j = await json(r);
  const cats = j.data.categories;
  const total = cats.reduce((n, c) => n + c.prices.length, 0);
  check("3/4 price options: 7 active categories, 127 active prices, loaded from Supabase", r.status === 200 && cats.length === 7 && total === 127, `${cats.length} cats / ${total} prices`);
  const expectedUnits = { "single-drawn-hair": ["100g_piece"], "raw-double-drawn-hair": ["kg", "bundle"], "blonde-613-wefted-hair": ["bundle"], "blonde-613-bulk-hair": ["kg"], "closure-double-drawn-hair": ["piece"], "frontal-double-drawn-hair": ["piece"], "second-quality-double-drawn-hair": ["bundle"] };
  check("each category offers exactly its expected units (Raw Double Drawn: kg + bundle)", cats.every((c) => c.prices.every((p) => expectedUnits[c.slug].includes(p.unit)) && expectedUnits[c.slug].every((u) => c.prices.some((p) => p.unit === u))));
  check("subtypes per category match the catalogue", JSON.stringify(Object.fromEntries(cats.map((c) => [c.slug, [...new Set(c.prices.map((p) => p.subtype))].sort()]))) === JSON.stringify({
    "single-drawn-hair": ["Curly", "Straight & Wavy"], "raw-double-drawn-hair": ["Curly (Wavy & Curly)", "Straight"], "blonde-613-wefted-hair": ["Standard"],
    "blonde-613-bulk-hair": ["Standard"], "closure-double-drawn-hair": ["4x4 Closure", "5x5 Closure", "HD Closure"], "frontal-double-drawn-hair": ["HD Frontal", "Normal Frontal"], "second-quality-double-drawn-hair": ["Straight & Baby Curly"],
  }));
  const bySlug = Object.fromEntries(cats.map((c) => [c.slug, c]));
  const pick = (slug, subtype, length, style, unit) => ({ ...bySlug[slug].prices.find((p) => p.subtype === subtype && p.length === length && (!unit || p.unit === unit)), categoryId: bySlug[slug].id, style });
  const it = (p, quantity) => ({ category_id: p.categoryId, unit: p.unit, style: p.style, length: p.length, quantity });
  const single16 = pick("single-drawn-hair", "Straight & Wavy", "16", "Straight");   // $65  per 100g piece
  const rawKg20 = pick("raw-double-drawn-hair", "Straight", "20", "Straight", "kg");       // $1,050 per kg
  const closure12 = pick("closure-double-drawn-hair", "4x4 Closure", "12", "4x4 Closure"); // $60 per piece
  check("catalogue prices as expected ($65 / $1,050 / $60)", single16.priceUsd === 65 && rawKg20.priceUsd === 1050 && closure12.priceUsd === 60);

  const rawBundle16 = pick("raw-double-drawn-hair", "Curly (Wavy & Curly)", "16", "Wavy", "bundle");   // $90 per bundle
  const rawBundleStraight8 = pick("raw-double-drawn-hair", "Straight", "8", "Straight", "bundle");   // $30 per bundle
  const rawKgCurly16 = pick("raw-double-drawn-hair", "Curly (Wavy & Curly)", "16", "Curly", "kg");   // $900 per kg
  check("new bundle prices present: Straight 8=$30, Curly 16=$90; kg Curly 16=$900", rawBundleStraight8.priceUsd === 30 && rawBundle16.priceUsd === 90 && rawKgCurly16.priceUsd === 900);
  const rawCat = bySlug["raw-double-drawn-hair"];
  check("Raw Double Drawn: 36 prices, 18 kg + 18 bundle", rawCat.prices.length === 36 && rawCat.prices.filter((p) => p.unit === "kg").length === 18 && rawCat.prices.filter((p) => p.unit === "bundle").length === 18);

  // ---------- A. customer search ----------
  customerId = (await db.from("customers").insert({ name: `${TAG} Customer`, phone: "5550199", email: `${TAG.replace(/ /g, "").toLowerCase()}@example.com` }).select().single()).data.id;
  const search = async (q) => (await json(await api(`/api/orders/customers?q=${encodeURIComponent(q)}`))).data.customers;
  check("2 customer search by name", (await search(`${TAG} customer`)).some((c) => c.id === customerId));
  check("customer search by phone", (await search("5550199")).some((c) => c.id === customerId));
  check("customer search by email", (await search(TAG.replace(/ /g, "").toLowerCase())).some((c) => c.id === customerId));

  // ---------- A. validation (nothing may be saved) ----------
  const order = (over = {}) => ({ customer_id: customerId, items: [it(single16, 2)], ...over });
  const post = (body, headers = {}) => api("/api/orders", { method: "POST", body, headers });
  const bad = async (label, body, expectField) => {
    const res = await post(body); const out = await json(res);
    check(`rejects ${label} (400)`, res.status === 400 && out.ok === false && (!expectField || JSON.stringify(out.error.fields ?? {}).includes(expectField)), `status ${res.status} ${JSON.stringify(out.error?.fields ?? out.error?.message)}`);
  };
  await bad("missing customer", { items: order().items }, "customer_id");
  await bad("unknown customer", order({ customer_id: crypto.randomUUID() }), "customer_id");
  await bad("no items", order({ items: [] }));
  await bad("quantity 0", order({ items: [it(single16, 0)] }), "items.0.quantity");
  await bad("negative quantity", order({ items: [it(single16, -2)] }), "items.0.quantity");
  await bad("9 decimal quantity on a whole-number unit (100g piece)", order({ items: [it(single16, 2.5)] }), "items.0.quantity");
  await bad("decimal quantity on a piece product (closure)", order({ items: [it(closure12, "1.5")] }), "items.0.quantity");
  await bad("4-decimal kg quantity", order({ items: [it(rawKg20, "1.2345")] }), "items.0.quantity");
  await bad("huge quantity", order({ items: [it(single16, 10001)] }), "items.0.quantity");
  await bad("non-numeric quantity", order({ items: [it(single16, "abc")] }), "items.0.quantity");
  await bad("unit not offered for the category (Raw Double Drawn per piece)", order({ items: [{ ...it(rawKg20, 1), unit: "piece" }] }), "items.0");
  await bad("combined catalogue label is not a valid style", order({ items: [{ ...it(rawKg20, 1), style: "Curly (Wavy & Curly)" }] }), "items.0");
  await bad("style with no catalogue price (Wavy for Second Quality)", order({ items: [{ category_id: bySlug["second-quality-double-drawn-hair"].id, unit: "bundle", style: "Wavy", length: "8", quantity: 1 }] }), "items.0");
  await bad("length that does not exist for the unit", order({ items: [{ ...it(rawKg20, 1), length: "99" }] }), "items.0");
  await bad("category that does not exist", order({ items: [{ ...it(rawKg20, 1), category_id: crypto.randomUUID() }] }), "items.0");
  await bad("decimal quantity on a per-bundle price (Raw Double Drawn bundle)", order({ items: [it(rawBundle16, "2.5")] }), "items.0.quantity");
  await bad("old-style payload with a price id is refused (price is never client-supplied)", order({ items: [{ hair_price_id: single16.id, quantity: 1 }] }));
  await bad("client-supplied price on an item", order({ items: [{ ...it(rawBundle16, 1), price_usd: 1 }] }));
  await bad("malformed category id", order({ items: [{ ...it(rawKg20, 1), category_id: "nope" }] }));
  await bad("negative shipping", order({ shipping_usd: "-5" }), "shipping_usd");
  await bad("shipping with 3 decimals", order({ shipping_usd: "5.555" }), "shipping_usd");
  await bad("initial payment above the total ($130)", order({ initial_payment: { amount_usd: "130.01" } }), "initial_payment");
  await bad("client-supplied prices/totals (unknown fields)", { ...order(), total_usd: 1, items: [{ ...it(single16, 1), unit_price_usd: 1 }] });
  r = await post(order(), { Origin: "https://evil.example" }); check("cross-origin POST rejected (403)", r.status === 403);
  check("19 invalid input saved nothing", JSON.stringify(await counts()) === JSON.stringify(before));

  // 10. valid decimal kg quantities pass validation
  const probe = await db.rpc("create_order_with_invoice", { p: { customer_id: crypto.randomUUID(), items: [] } });
  const installed = !(probe.error && (probe.error.code === "PGRST202" || /could not find the function/i.test(probe.error.message)));

  if (!installed) {
    r = await post(order({ items: [it(rawKg20, "1.5")] })); j = await json(r);
    check("valid order is held back safely while the database function is not installed (503 NOT_CONFIGURED)", r.status === 503 && j.error.code === "NOT_CONFIGURED", j.error?.message);
    check("nothing partially saved", JSON.stringify(await counts()) === JSON.stringify(before));
    skip("PHASE B (full save, items, invoice INV00067, payments, snapshots, duplicates, concurrency, rollback) — install docs/sql/001_create_order_with_invoice.sql first");
  } else {
    // ---------- B. full workflow ----------
    const sample = {
      customer_id: customerId, order_date: "2026-12-22", notes: "ZZ-TEST order", shipping_usd: "25.50",
      initial_payment: { amount_usd: "100", method: "Bank transfer" },
      items: [it(single16, 2), it(rawKg20, "1.5"), it(closure12, 3)],
    };
    const key = crypto.randomUUID();
    const [a, b] = await Promise.all([post(sample, { "Idempotency-Key": key }), post(sample, { "Idempotency-Key": key })]);
    const ja = await json(a), jb = await json(b);
    check("15 save order succeeds (201)", a.status === 201 && ja.ok, JSON.stringify(ja.error ?? ""));
    const o = ja.data;
    orderIds.add(o.order.id);
    check("20 duplicate submission returns the same order (one row)", jb.data?.order.id === o.order.id && (await db.from("orders").select("id", { count: "exact", head: true }).eq("customer_id", customerId)).count === 1);
    const orow = (await db.from("orders").select("*").eq("id", o.order.id).single()).data;
    check("16 order saved: pending, correct customer/date/notes, ORD number", orow.status === "pending" && orow.customer_id === customerId && orow.order_date === "2026-12-22" && orow.notes === "ZZ-TEST order" && /^ORD\d{5,}$/.test(orow.order_number), orow.order_number);
    const items = (await db.from("order_items").select("*").eq("order_id", o.order.id)).data;
    const line = (hp) => items.find((i) => i.hair_price_id === hp.id);
    check("16 three items saved with exact quantities", items.length === 3 && Number(line(single16).quantity) === 2 && Number(line(rawKg20).quantity) === 1.5 && Number(line(closure12).quantity) === 3);
    check("17 unit prices are snapshots of the active catalogue prices", Number(line(single16).unit_price_usd) === 65 && Number(line(rawKg20).unit_price_usd) === 1050 && Number(line(closure12).unit_price_usd) === 60);
    check("11/12 line totals: 2x65=130, 1.5x1050=1575, 3x60=180", Number(line(single16).line_total_usd) === 130 && Number(line(rawKg20).line_total_usd) === 1575 && Number(line(closure12).line_total_usd) === 180);
    check("labels/units saved from catalogue", line(rawKg20).unit === "kg" && line(rawKg20).subtype === "Straight" && line(rawKg20).length_label === "20" && line(single16).unit === "100g_piece" && line(closure12).unit === "piece");
    const inv = (await db.from("invoices").select("*").eq("order_id", o.order.id).single()).data;
    check("18 invoice: INV number, USD, subtotal 1885, shipping 25.50, total 1910.50, paid 100, balance 1810.50, partially_paid",
      /^INV\d{5,}$/.test(inv.invoice_number) && inv.currency === "USD" && Number(inv.subtotal_usd) === 1885 && Number(inv.shipping_usd) === 25.5 && Number(inv.total_usd) === 1910.5 && Number(inv.amount_paid_usd) === 100 && Number(inv.balance_due_usd) === 1810.5 && inv.status === "partially_paid", inv.invoice_number);
    check("invoice dates: issue = order date, due = +7 days", inv.issue_date === "2026-12-22" && inv.due_date === "2026-12-29");
    const pays = (await db.from("payments").select("*").eq("invoice_id", inv.id)).data;
    check("14/18 initial payment recorded ($100, bank transfer) and equals invoice paid", pays.length === 1 && Number(pays[0].amount_usd) === 100 && pays[0].payment_method === "Bank transfer");
    check("API response matches database", o.invoice.total === 1910.5 && o.invoice.balance === 1810.5 && o.customer.name === `${TAG} Customer` && o.order.status === "pending");

    // Per Bundle vs Per KG in the same category, Wavy / Curly using the combined catalogue price
    const bw = await json(await post({ ...sample, initial_payment: null, shipping_usd: "0", items: [it(rawBundle16, 3), it(rawKgCurly16, "1.5"), it(rawBundleStraight8, 10)] }));
    orderIds.add(bw.data?.order.id);
    const bwItems = bw.data ? (await db.from("order_items").select("*").eq("order_id", bw.data.order.id)).data : [];
    const bundleWavy = bwItems.find((i) => i.unit === "bundle" && i.length_label === "16");
    const kgCurly = bwItems.find((i) => i.unit === "kg");
    const bundleStraight = bwItems.find((i) => i.unit === "bundle" && i.length_label === "8");
    check("bundle order: Wavy bundle 16 = 3 x $90 saved with unit bundle and catalogue subtype", bw.ok && bundleWavy && Number(bundleWavy.quantity) === 3 && Number(bundleWavy.unit_price_usd) === 90 && Number(bundleWavy.line_total_usd) === 270 && bundleWavy.subtype === "Curly (Wavy & Curly)", JSON.stringify(bw.error ?? ""));
    check("chosen style kept in the item description (Wavy / Curly / Straight)", bundleWavy?.item_description === 'Raw Double Drawn Hair - Wavy - 16"' && kgCurly?.item_description === 'Raw Double Drawn Hair - Curly - 16"' && bundleStraight?.item_description === 'Raw Double Drawn Hair - Straight - 8"', JSON.stringify(bwItems.map((i) => i.item_description)));
    check("kg order line: Curly kg 16 = 1.5 x $900 = $1,350, saved unit kg", kgCurly && Number(kgCurly.unit_price_usd) === 900 && Number(kgCurly.line_total_usd) === 1350 && Number(kgCurly.quantity) === 1.5);
    check("bundle Straight 8 = 10 x $30 = $300; invoice subtotal 270+1350+300 = $1,920", bundleStraight && Number(bundleStraight.line_total_usd) === 300 && bw.data?.invoice.subtotal === 1920);
    const detail = await json(await api(`/api/orders/${bw.data.order.id}`));
    check("order detail shows the chosen style and unit with saved prices", detail.data.items.some((i) => i.style === "Wavy" && i.unit === "bundle" && i.unitPrice === 90) && detail.data.items.some((i) => i.style === "Curly" && i.unit === "kg"));

    // paid in full / unpaid
    const full = await json(await post({ ...sample, shipping_usd: "0", initial_payment: { amount_usd: "1885" } }));
    orderIds.add(full.data?.order.id);
    check("payment equal to total -> invoice paid, balance 0", full.data?.invoice.status === "paid" && full.data.invoice.balance === 0, JSON.stringify(full.error ?? ""));
    const none = await json(await post({ ...sample, initial_payment: null }));
    orderIds.add(none.data?.order.id);
    const nonePays = (await db.from("payments").select("id", { count: "exact", head: true }).eq("invoice_id", none.data.invoice.id)).count;
    check("no payment -> unpaid, balance = total, no payment row", none.data.invoice.status === "unpaid" && none.data.invoice.balance === 1910.5 && nonePays === 0);

    // concurrency: unique numbers
    const many = await Promise.all(Array.from({ length: 6 }, () => post(sample).then(json)));
    many.forEach((m) => m.data && orderIds.add(m.data.order.id));
    const on = many.map((m) => m.data?.order.orderNumber), inn = many.map((m) => m.data?.invoice.invoiceNumber);
    check("6 concurrent orders get unique order and invoice numbers", many.every((m) => m.ok) && new Set(on).size === 6 && new Set(inn).size === 6, `${on.join(",")} / ${inn.join(",")}`);

    // inactive price
    restorePrice = (await db.from("hair_prices").select("*").eq("id", closure12.id).single()).data;
    await db.from("hair_prices").update({ is_active: false }).eq("id", closure12.id);
    const beforeInactive = await counts();
    r = await post(sample); j = await json(r);
    check("19 inactive price cannot be ordered (400, nothing saved)", r.status === 400 && JSON.stringify(j.error.fields).includes("items.2") && JSON.stringify(await counts()) === JSON.stringify(beforeInactive));
    check("inactive price is absent from price options", !(await json(await api("/api/orders/price-options"))).data.categories.some((c) => c.prices.some((p) => p.id === closure12.id)));
    await db.from("hair_prices").update({ is_active: restorePrice.is_active, updated_at: restorePrice.updated_at }).eq("id", closure12.id);

    // 17b historical price after a catalogue edit
    const oldPrice = (await db.from("hair_prices").select("price_usd, updated_at").eq("id", single16.id).single()).data;
    await db.from("hair_prices").update({ price_usd: 99 }).eq("id", single16.id);
    const after = (await db.from("order_items").select("unit_price_usd, line_total_usd").eq("order_id", o.order.id).eq("hair_price_id", single16.id).single()).data;
    const fresh = await json(await post({ ...sample, initial_payment: null, items: [it(single16, 1)] }));
    if (fresh.data) orderIds.add(fresh.data.order.id);
    check("historical item price unchanged after a catalogue edit; new orders use the new price", Number(after.unit_price_usd) === 65 && fresh.data?.invoice.subtotal === 99);
    await db.from("hair_prices").update({ price_usd: oldPrice.price_usd, updated_at: oldPrice.updated_at }).eq("id", single16.id);

    // atomic rollback straight at the database function
    const beforeRb = await counts();
    const rb = await db.rpc("create_order_with_invoice", { p: { customer_id: customerId, shipping_usd: "0", items: [{ hair_price_id: single16.id, quantity: "1" }, { hair_price_id: single16.id, quantity: "-1" }] } });
    check("atomic: a failing item rolls back the whole order (no partial rows)", !!rb.error && JSON.stringify(await counts()) === JSON.stringify(beforeRb));
  }

  r = await api("/orders/new"); check("page /orders/new loads (200)", r.status === 200);
  const body = await (await api("/api/orders/price-options")).text();
  check("responses contain no secrets", !/sb_secret|service_role|ADMIN_SESSION/i.test(body));

  // ---------- database failure ----------
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const cookieB = await login();
  const rb2 = await fetch(BASE + "/api/orders/price-options", { headers: { cookie: cookieB } }); const t = await rb2.text();
  check("22 database failure returns safe 503", rb2.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT/i.test(t), t);
} catch (e) {
  console.log("FAIL  unexpected error:", e.message); failed++;
} finally {
  // ---- cleanup: only rows created here ----
  if (restorePrice) await db.from("hair_prices").update({ is_active: restorePrice.is_active, updated_at: restorePrice.updated_at }).eq("id", restorePrice.id);
  if (customerId) {
    const os = (await db.from("orders").select("id").eq("customer_id", customerId)).data ?? [];
    os.forEach((x) => orderIds.add(x.id));
    const ids = [...orderIds].filter(Boolean);
    if (ids.length) {
      const invs = (await db.from("invoices").select("id").in("order_id", ids)).data ?? [];
      if (invs.length) await db.from("payments").delete().in("invoice_id", invs.map((i) => i.id));
      await db.from("invoices").delete().in("order_id", ids);
      await db.from("order_items").delete().in("order_id", ids);
      await db.from("orders").delete().in("id", ids);
    }
    await db.from("customers").delete().eq("id", customerId);
  }
  stop(server);
  const left = (await db.from("customers").select("id", { count: "exact", head: true }).ilike("name", `${TAG}%`)).count;
  const c = await counts();
  check("cleanup: test customer, orders, items, invoices and payments removed", left === 0 && Object.values(c).every((n) => n === 0), JSON.stringify(c));
  const data = (await import("node:child_process")).spawnSync(process.execPath, ["scripts/verify-catalogue-data.mjs"], { encoding: "utf8" });
  check("catalogue still matches the supplied price lists (127/127)", data.status === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll order checks passed");
process.exit(failed ? 1 : 0);
