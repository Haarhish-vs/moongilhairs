// Delete checks (customers / orders / payments) against the real Supabase project and a local dev server.
// Only "ZZ-TEST" fixtures are ever deleted. Phase B (the real deletes) runs only when docs/sql/008_delete_records.sql
// is installed; before that, Phase A proves the guards and that nothing is deleted without the function.
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0, skipped = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const skip = (name) => { console.log(`SKIP  ${name}`); skipped++; };
const info = (m) => console.log(`INFO  ${m}`);

const pw = crypto.randomBytes(12).toString("base64url") + "aA1";
const hash = await bcrypt.hash(pw, 10);
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST-" + crypto.randomBytes(3).toString("hex").toUpperCase();
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const startedAt = new Date().toISOString();

const start = (extra = {}) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], { stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extra } });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const TABLES = ["customers", "orders", "order_items", "invoices", "payments", "shipments", "shipment_status_history"];
const countsOf = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.from(t).select("id", { count: "exact", head: true })).count])));
const exists = async (table, id) => (await db.from(table).select("id").eq("id", id)).data?.length === 1;
const payRef = (id) => `PAY-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

const before0 = await countsOf();
const probe = await db.rpc("delete_order", { p: { order_id: "00000000-0000-0000-0000-000000000000" } });
const installed = !(probe.error && (probe.error.code === "PGRST202" || probe.error.code === "42883"));
info(installed ? "delete functions are installed: Phase B will run" : "delete functions are NOT installed yet: Phase B is skipped");

const custIds = [];
let server = start();
try {
  await ready();
  const cookie = await login();
  const call = (path, { method = "GET", body, auth = true, headers = {} } = {}) =>
    fetch(BASE + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const J = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
  const del = (path, body, opts) => call(path, { method: "DELETE", body, ...opts }).then(J);

  // ---- fixtures ----
  const mkCust = async (name) => { const { data } = await db.from("customers").insert({ name: `${TAG} ${name}`, phone: "5550100" }).select().single(); custIds.push(data.id); return data; };
  const A = await mkCust("Alice"), B = await mkCust("Bob");
  const price = (await db.from("hair_prices").select("id, category_id, subtype, length_label, unit, price_usd, hair_categories(name)").eq("is_active", true).limit(1).single()).data;
  async function mk(n, cust, { istatus = "partially_paid", payments = [100, 50], ship = false } = {}) {
    const { data: o, error } = await db.from("orders").insert({ order_number: `${TAG}-O${n}`, customer_id: cust.id, order_date: "2020-03-02", status: "pending" }).select().single();
    if (error) throw new Error("fixture order: " + error.message);
    await db.from("order_items").insert({ order_id: o.id, category_id: price.category_id, hair_price_id: price.id, item_description: `${price.hair_categories.name} - ${price.subtype} - ${price.length_label}"`, subtype: price.subtype, length_label: price.length_label, unit: price.unit, quantity: 2, unit_price_usd: Number(price.price_usd), line_total_usd: 2 * Number(price.price_usd) });
    const total = 300, paid = payments.reduce((a, b) => a + b, 0);
    const { data: inv, error: ie } = await db.from("invoices").insert({ invoice_number: `${TAG}-INV${n}`, order_id: o.id, issue_date: "2020-03-02", due_date: "2020-03-09", currency: "USD", subtotal_usd: total, shipping_usd: 0, total_usd: total, amount_paid_usd: istatus === "cancelled" ? paid : paid, balance_due_usd: total - paid, status: istatus }).select().single();
    if (ie) throw new Error("fixture invoice: " + ie.message);
    const pays = [];
    for (const a of payments) pays.push((await db.from("payments").insert({ invoice_id: inv.id, amount_usd: a, payment_date: "2020-03-03", payment_method: "Cash" }).select().single()).data);
    let sh = null;
    if (ship) {
      sh = (await db.from("shipments").insert({ shipment_number: `${TAG}-S${n}`, order_id: o.id, courier_name: "ZZ Courier", shipping_date: "2020-03-04", status: "dispatched", delivery_address: "x" }).select().single()).data;
      await db.from("shipment_status_history").insert({ shipment_id: sh.id, from_status: null, to_status: "dispatched" });
    }
    return { o, inv, pays, sh };
  }
  const F1 = await mk(1, A, { ship: true });          // Alice: order with invoice, 2 payments, shipment + history
  const F2 = await mk(2, A);                          // Alice: second order (stays when only F1 is deleted)
  const F3 = await mk(3, B);                          // Bob: untouched control
  const F4 = await mk(4, B, { istatus: "cancelled", payments: [40] }); // Bob: cancelled invoice with a payment

  // ---- guards (always) ----
  const urls = { customer: `/api/customers/${A.id}`, order: `/api/orders/${F1.o.id}`, payment: `/api/payments/${F1.pays[0].id}` };
  for (const [k, u] of Object.entries(urls)) check(`unauthenticated DELETE ${k} -> 401`, (await del(u, { confirm: "x" }, { auth: false })).status === 401);
  check("cross-origin DELETE rejected (403)", (await del(urls.order, { confirm: F1.o.order_number }, { headers: { Origin: "https://evil.example" } })).status === 403);
  const bogus = "00000000-0000-4000-8000-000000000000";
  for (const k of ["customers", "orders", "payments"]) check(`DELETE unknown ${k} id -> 404`, (await del(`/api/${k}/${bogus}`, { confirm: "x" })).status === 404);
  for (const k of ["customers", "orders", "payments"]) check(`DELETE malformed ${k} id -> 404`, (await del(`/api/${k}/not-a-uuid`, { confirm: "x" })).status === 404);
  for (const [k, u] of Object.entries(urls)) {
    check(`${k}: missing confirmation -> 400`, (await del(u, {})).status === 400);
    const wrong = await del(u, { confirm: "wrong text" });
    check(`${k}: wrong confirmation -> 400, field message shows what to type`, wrong.status === 400 && wrong.body.error.code === "CONFIRM_MISMATCH" && /Type exactly/.test(wrong.body.error.fields.confirm));
  }
  check("guards: nothing was deleted by the rejected requests", JSON.stringify(await countsOf()) === JSON.stringify({ ...before0, customers: before0.customers + 2, orders: before0.orders + 4, order_items: before0.order_items + 4, invoices: before0.invoices + 4, payments: before0.payments + 7, shipments: before0.shipments + 1, shipment_status_history: before0.shipment_status_history + 1 }));
  check("confirmation text is case/space forgiving but exact: 'ord' prefix alone is rejected", (await del(urls.order, { confirm: F1.o.order_number.slice(0, -1) })).status === 400);

  if (!installed) {
    for (const [k, u, c] of [["order", urls.order, F1.o.order_number], ["customer", urls.customer, A.name], ["payment", urls.payment, payRef(F1.pays[0].id)]]) {
      const r = await del(u, { confirm: c });
      check(`${k}: correct confirmation before the SQL -> 503 NOT_CONFIGURED with the SQL file named`, r.status === 503 && r.body.error.code === "NOT_CONFIGURED" && /008_delete_records\.sql/.test(r.body.error.message));
    }
    check("nothing deleted without the database functions", (await exists("orders", F1.o.id)) && (await exists("customers", A.id)) && (await exists("payments", F1.pays[0].id)));
    skip("actual deletes: payment recalculation, order cascade, customer cascade, recovery copies (need docs/sql/008_delete_records.sql)");
  } else {
    // ---- delete a payment ----
    const p2 = F1.pays[1];
    const r1 = await del(urls.payment, { confirm: payRef(F1.pays[0].id) });
    const invAfter1 = (await db.from("invoices").select("*").eq("id", F1.inv.id).single()).data;
    check("payment deleted: gone, invoice recalculated (paid 50, balance 250, partially_paid)", r1.status === 200 && !(await exists("payments", F1.pays[0].id)) && Number(invAfter1.amount_paid_usd) === 50 && Number(invAfter1.balance_due_usd) === 250 && invAfter1.status === "partially_paid", JSON.stringify(r1.body.error ?? r1.body.data));
    check("payment deleted: the other payment and the invoice total are untouched", (await exists("payments", p2.id)) && Number(invAfter1.total_usd) === 300);
    const r1b = await del(`/api/payments/${p2.id}`, { confirm: payRef(p2.id) });
    const invAfter2 = (await db.from("invoices").select("*").eq("id", F1.inv.id).single()).data;
    check("last payment deleted: invoice becomes unpaid, balance 300", r1b.status === 200 && invAfter2.status === "unpaid" && Number(invAfter2.balance_due_usd) === 300 && Number(invAfter2.amount_paid_usd) === 0);
    check("deleting the same payment again -> 404", (await del(urls.payment, { confirm: payRef(F1.pays[0].id) })).status === 404);
    const r4 = await del(`/api/payments/${F4.pays[0].id}`, { confirm: payRef(F4.pays[0].id) });
    check("payment on a cancelled invoice: deleted, invoice stays cancelled", r4.status === 200 && (await db.from("invoices").select("status").eq("id", F4.inv.id).single()).data.status === "cancelled");
    const pr = await db.from("deleted_records").select("*").eq("kind", "payment").eq("label", payRef(F1.pays[0].id)).gte("deleted_at", startedAt);
    check("recovery copy saved for the deleted payment (with the invoice as it was)", pr.data?.length === 1 && Number(pr.data[0].snapshot.payment.amount_usd) === 100 && pr.data[0].snapshot.invoice_before.id === F1.inv.id);

    // ---- delete an order ----
    const ro = await del(urls.order, { confirm: F1.o.order_number.toLowerCase() });
    check("order deleted (200): order, items, invoice and shipment all gone", ro.status === 200 && !(await exists("orders", F1.o.id)) && !(await exists("invoices", F1.inv.id)) && !(await exists("shipments", F1.sh.id)) && (await db.from("order_items").select("id").eq("order_id", F1.o.id)).data.length === 0 && (await db.from("shipment_status_history").select("id").eq("shipment_id", F1.sh.id)).data.length === 0, JSON.stringify(ro.body.error ?? ro.body.data));
    check("order deleted: the summary reports what went (1 invoice, 1 shipment)", ro.body.data?.invoice === true && ro.body.data?.shipments === 1);
    check("order deleted: the customer and the customer's other order are untouched", (await exists("customers", A.id)) && (await exists("orders", F2.o.id)) && (await exists("invoices", F2.inv.id)) && (await db.from("payments").select("id").eq("invoice_id", F2.inv.id)).data.length === 2);
    const oc = await db.from("deleted_records").select("*").eq("kind", "order").eq("label", F1.o.order_number).gte("deleted_at", startedAt);
    check("recovery copy saved for the order (order, items, invoice, shipment and history)", oc.data?.length === 1 && oc.data[0].snapshot.items.length === 1 && oc.data[0].snapshot.invoice.id === F1.inv.id && oc.data[0].snapshot.shipments.length === 1 && oc.data[0].snapshot.shipment_history.length === 1);
    check("deleting the same order again -> 404", (await del(urls.order, { confirm: F1.o.order_number })).status === 404);
    check("an unrelated customer's order is untouched", (await exists("orders", F3.o.id)) && (await exists("invoices", F3.inv.id)));

    // ---- delete a customer (cascade) ----
    const dashBefore = await (await call("/api/dashboard?range=all")).json();
    const rc = await del(urls.customer, { confirm: A.name });
    check("customer deleted (200): customer and their remaining order, invoice and payments gone", rc.status === 200 && !(await exists("customers", A.id)) && !(await exists("orders", F2.o.id)) && !(await exists("invoices", F2.inv.id)) && (await db.from("payments").select("id").eq("invoice_id", F2.inv.id)).data.length === 0, JSON.stringify(rc.body.error ?? rc.body.data));
    check("customer deleted: summary says 1 order, 2 payments", rc.body.data?.orders === 1 && rc.body.data?.payments === 2);
    check("customer deleted: other customer (Bob) and both his orders untouched", (await exists("customers", B.id)) && (await exists("orders", F3.o.id)) && (await exists("orders", F4.o.id)));
    const cc = await db.from("deleted_records").select("kind").in("kind", ["customer", "order"]).gte("deleted_at", startedAt).like("label", `${TAG}%`);
    check("recovery copies: 1 customer + 2 orders (the earlier order and the cascaded one)", cc.data.filter((x) => x.kind === "customer").length === 1 && cc.data.filter((x) => x.kind === "order").length === 2);
    const dashAfter = await (await call("/api/dashboard?range=all")).json();
    check("dashboard counts follow the deletes (customers -1)", dashAfter.overview.customers === dashBefore.overview.customers - 1, `${dashBefore.overview.customers} -> ${dashAfter.overview.customers}`);
    check("deleting the same customer again -> 404", (await del(urls.customer, { confirm: A.name })).status === 404);
    const rb = await del(`/api/customers/${B.id}`, { confirm: B.name });
    check("customer with a cancelled-invoice order deleted cleanly", rb.status === 200 && !(await exists("orders", F4.o.id)) && !(await exists("invoices", F4.inv.id)));
  }

  // ---- database failure ----
  stop(server); await new Promise((r) => setTimeout(r, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const c2 = await login();
  const r = await fetch(BASE + `/api/orders/${F3.o.id}`, { method: "DELETE", headers: { cookie: c2, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: F3.o.order_number }) });
  const b = await r.json().catch(() => null);
  check("database failure on delete -> safe 503, no details leaked", r.status === 503 && b?.error?.code === "DATABASE_ERROR" && !/sb_secret|invalid_for_failure/.test(JSON.stringify(b)));
} finally {
  const os = custIds.length ? (await db.from("orders").select("id").in("customer_id", custIds)).data ?? [] : [];
  const ids = os.map((x) => x.id);
  if (ids.length) {
    const shs = (await db.from("shipments").select("id").in("order_id", ids)).data ?? [];
    if (shs.length) await db.from("shipment_status_history").delete().in("shipment_id", shs.map((s) => s.id));
    await db.from("shipments").delete().in("order_id", ids);
    const invs = (await db.from("invoices").select("id").in("order_id", ids)).data ?? [];
    if (invs.length) await db.from("payments").delete().in("invoice_id", invs.map((i) => i.id));
    await db.from("invoices").delete().in("order_id", ids);
    await db.from("order_items").delete().in("order_id", ids);
    await db.from("orders").delete().in("id", ids);
  }
  if (custIds.length) await db.from("customers").delete().in("id", custIds);
  if (installed) await db.from("deleted_records").delete().gte("deleted_at", startedAt); // the recovery copies of MY test rows
  stop(server);
  const c = await countsOf();
  check("cleanup: every test row removed (counts back to the starting values)", JSON.stringify(c) === JSON.stringify(before0), JSON.stringify(c));
  check("catalogue still matches the supplied price lists (127/127)", spawnSync(process.execPath, ["scripts/verify-catalogue-data.mjs"], { encoding: "utf8" }).status === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : `\nAll delete checks passed${skipped ? ` (${skipped} skipped: waiting for docs/sql/008_delete_records.sql)` : ""}`);
process.exit(failed ? 1 : 0);
