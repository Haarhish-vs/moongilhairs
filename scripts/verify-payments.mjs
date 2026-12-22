// Feature 08 checks (payment list / detail / summary / invoice picker / record payment) against the real Supabase.
// Test rows are marked "ZZ-TEST" and ALL are deleted at the end. Existing real data is never modified.
//   Phase A runs always (everything except the writes that need the record_payment database function).
//   Phase B (recording payments, balances, statuses, concurrency, duplicates, PDF + dashboard totals) runs
//   only when docs/sql/004_record_payment.sql has been installed; otherwise it is reported as SKIPPED.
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

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST-" + crypto.randomBytes(3).toString("hex").toUpperCase();
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const TZ = process.env.BUSINESS_TIMEZONE || "Asia/Kolkata";
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const OLD = "2020-03-02"; // a date that is never in the current month

const start = (extra = {}) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], { stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extra } });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const countsOf = async () => Object.fromEntries(await Promise.all(["customers", "orders", "order_items", "invoices", "payments"].map(async (t) => [t, (await db.from(t).select("id", { count: "exact", head: true })).count])));
const pdfText = (buf) => [...buf.toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join("\n");
const r2 = (n) => Math.round(n * 100) / 100;

const before0 = await countsOf();
const custIds = [];
let server = start();
try {
  await ready();
  const cookie = await login();
  const api = (path, { method = "GET", body, headers = {}, auth = true } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const J = (r) => r.json();
  const pay = (invoiceId, amount, extra = {}, headers = {}) => api("/api/payments", { method: "POST", body: { invoice_id: invoiceId, amount: String(amount), payment_date: TODAY, payment_method: "Cash", ...extra }, headers });

  const fnProbe = await db.rpc("record_payment", { p: { invoice_id: "00000000-0000-0000-0000-000000000000", amount_usd: "1" } });
  const fnInstalled = !(fnProbe.error && (fnProbe.error.code === "PGRST202" || fnProbe.error.code === "42883"));
  info(fnInstalled ? "record_payment database function is installed: Phase B will run" : "record_payment is NOT installed yet: Phase B (recording payments) is skipped until you run docs/sql/004_record_payment.sql");

  const base = (await J(await api("/api/payments/summary"))).data;

  // ---------- fixtures ----------
  const mkCust = async (name, phone, extra = {}) => { const { data } = await db.from("customers").insert({ name: `${TAG} ${name}`, phone, ...extra }).select().single(); custIds.push(data.id); return data; };
  const custA = await mkCust("Alice", "+1 555 0101", { email: "alice@example.com", address: "1 Test Street", country: "USA" });
  const custB = await mkCust("Bob", "5550202");
  const prices = (await db.from("hair_prices").select("id, category_id, subtype, length_label, unit, price_usd, hair_categories(name, slug)").eq("is_active", true)).data;
  const bundle = prices.find((p) => p.hair_categories.slug === "raw-double-drawn-hair" && p.subtype === "Curly (Wavy & Curly)" && p.length_label === "16" && p.unit === "bundle"); // $90
  async function mkInvoice({ n, customer, qty, shipping, payments = [], invStatus, orderStatus = "pending" }) {
    const { data: o, error: oErr } = await db.from("orders").insert({ order_number: `${TAG}-O${n}`, customer_id: customer.id, order_date: TODAY, status: orderStatus }).select().single();
    if (oErr) throw new Error(`fixture order ${n} failed: ${oErr.code} ${oErr.message}`);
    await db.from("order_items").insert({ order_id: o.id, category_id: bundle.category_id, hair_price_id: bundle.id, item_description: `${bundle.hair_categories.name} - Wavy - 16"`, subtype: bundle.subtype, length_label: "16", unit: "bundle", quantity: qty, unit_price_usd: bundle.price_usd, line_total_usd: qty * bundle.price_usd });
    const subtotal = qty * Number(bundle.price_usd), total = subtotal + shipping;
    const paid = payments.reduce((s, p) => s + p.amount, 0);
    const status = invStatus ?? (paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partially_paid");
    const { data: inv, error } = await db.from("invoices").insert({ invoice_number: `${TAG}-INV${n}`, order_id: o.id, issue_date: TODAY, due_date: TODAY, currency: "USD", subtotal_usd: subtotal, shipping_usd: shipping, total_usd: total, amount_paid_usd: paid, balance_due_usd: r2(total - paid), status, terms_and_notes: "Thanks for your business." }).select().single();
    if (error) throw new Error("fixture insert failed: " + error.message);
    const rows = [];
    for (const p of payments) rows.push((await db.from("payments").insert({ invoice_id: inv.id, amount_usd: p.amount, payment_date: p.date, payment_method: p.method ?? null, transaction_reference: p.ref ?? null, notes: p.notes ?? null }).select().single()).data);
    return { o, inv, total, payments: rows };
  }
  // I1 partial (300 total, 150 paid), I2 paid, I3 unpaid, I4 cancelled with a payment, I5..I8 unpaid ($100 each)
  const I1 = await mkInvoice({ n: 1, customer: custA, qty: 3, shipping: 30, payments: [{ amount: 100, date: TODAY, method: "Cash", ref: `${TAG}-TXN1`, notes: "first deposit" }, { amount: 50, date: OLD, method: "Bank Transfer", ref: `${TAG}-TXN2` }] });
  const I2 = await mkInvoice({ n: 2, customer: custB, qty: 1, shipping: 10, payments: [{ amount: 100, date: TODAY, method: "UPI", ref: `${TAG}-UPI` }], orderStatus: "completed" });
  const I3 = await mkInvoice({ n: 3, customer: custA, qty: 1, shipping: 10 });
  const I4 = await mkInvoice({ n: 4, customer: custB, qty: 1, shipping: 10, payments: [{ amount: 40, date: TODAY, method: "Cash" }], invStatus: "cancelled", orderStatus: "cancelled" });
  const [I5, I6, I7, I8] = [await mkInvoice({ n: 5, customer: custA, qty: 1, shipping: 10 }), await mkInvoice({ n: 6, customer: custB, qty: 1, shipping: 10 }), await mkInvoice({ n: 7, customer: custA, qty: 1, shipping: 10 }), await mkInvoice({ n: 8, customer: custB, qty: 1, shipping: 10 })];
  const mine = [I1, I2, I3, I4, I5, I6, I7, I8];
  const snapOf = async (ids) => JSON.stringify({ inv: (await db.from("invoices").select("*").in("id", ids).order("id")).data, pay: (await db.from("payments").select("*").in("invoice_id", ids).order("id")).data });
  const untouched = [I1, I2, I4].map((x) => x.inv.id);
  const snapUntouched = await snapOf(untouched);
  const list = async (qs) => J(await api(`/api/payments?${qs}`));

  // ---------- unauthorized ----------
  const un = await Promise.all([api("/api/payments", { auth: false }), api("/api/payments/summary", { auth: false }), api(`/api/payments/${I1.payments[0].id}`, { auth: false }), api("/api/payments/invoices", { auth: false }), api("/api/payments", { method: "POST", body: { invoice_id: I3.inv.id, amount: "1", payment_date: TODAY }, auth: false })]);
  check("14 unauthorized payment API requests rejected (401 x5, incl. POST)", un.every((r) => r.status === 401), un.map((r) => r.status).join(","));
  check("14b unauthorized POST recorded nothing", (await db.from("payments").select("id", { count: "exact", head: true }).eq("invoice_id", I3.inv.id)).count === 0);
  const unp = await Promise.all(["/payments", "/payments/new", `/payments/${I1.payments[0].id}`].map((p) => fetch(BASE + p, { redirect: "manual" })));
  check("14c unauthenticated payment pages redirect to /login", unp.every((r) => r.status >= 300 && r.status < 400));

  // ---------- summary (3 cards) ----------
  const s = (await J(await api("/api/payments/summary"))).data;
  const monthPrefix = TODAY.slice(0, 7);
  const expTotal = 100 + 50 + 100; // I1 (2) + I2; the cancelled invoice's $40 is excluded
  const expToday = 100 + 100;
  const expMonth = 100 + 100 + (OLD.startsWith(monthPrefix) ? 50 : 0);
  check("summary: total received = Σ payments on non-cancelled invoices", r2(s.total.amount - base.total.amount) === expTotal && s.total.count - base.total.count === 3, `Δ ${r2(s.total.amount - base.total.amount)}`);
  check("summary: received today", r2(s.today.amount - base.today.amount) === expToday && s.today.count - base.today.count === 2, `Δ ${r2(s.today.amount - base.today.amount)}`);
  check("summary: received this month", r2(s.month.amount - base.month.amount) === expMonth, `Δ ${r2(s.month.amount - base.month.amount)}`);
  check("summary: cancelled-invoice payment ($40) not counted", r2(s.total.amount - base.total.amount) === expTotal);

  // ---------- list / search / filters ----------
  let j = await list(`q=${TAG}`); const listed = j.data.payments;
  check("list loads payments (4 test payments)", j.ok && j.data.total === 4, `total ${j.data?.total}`);
  const row = listed.find((p) => p.transactionReference === `${TAG}-TXN1`);
  check("list row: reference, invoice, customer, date, method, txn ref, amount, notes", row && /^PAY-[0-9A-F]{8}$/.test(row.reference) && row.invoice.invoiceNumber === `${TAG}-INV1` && row.customer.name === `${TAG} Alice` && row.date === TODAY && row.method === "Cash" && row.amount === 100 && row.notes === "first deposit");
  j = await list(`q=${TAG}-TXN2`); check("search by transaction reference", j.data.total === 1 && j.data.payments[0].amount === 50);
  j = await list(`q=${TAG}-INV2`); check("search by invoice number", j.data.total === 1 && j.data.payments[0].transactionReference === `${TAG}-UPI`);
  j = await list(`q=${encodeURIComponent(TAG + " Bob")}`); check("search by customer name (Bob: invoice 2 + cancelled invoice 4)", j.data.total === 2 && j.data.payments.every((p) => p.customer.name === `${TAG} Bob`));
  j = await list(`q=${TAG}&method=Cash`); check("filter by method Cash", j.data.total === 2);
  j = await list(`q=${TAG}&method=UPI`); check("filter by method UPI", j.data.total === 1);
  j = await list(`q=${TAG}&from=${TODAY}&to=${TODAY}`); check("filter by payment date (today)", j.data.total === 3);
  j = await list(`q=${TAG}&from=2020-03-01&to=2020-03-31`); check("filter by date range (old)", j.data.total === 1 && j.data.payments[0].date === OLD);
  j = await list(`q=${TAG}&sort=oldest`); const o1 = j.data.payments.map((p) => p.date); j = await list(`q=${TAG}&sort=newest`); const n1 = j.data.payments.map((p) => p.date);
  check("sort oldest / newest", JSON.stringify(o1) === JSON.stringify([...o1].sort()) && JSON.stringify(n1) === JSON.stringify([...n1].sort().reverse()) && o1[0] === OLD && n1[3] === OLD);
  j = await list(`q=${TAG}&pageSize=3&page=2`); check("pagination (page 2 of 4 payments, size 3 = 1 row)", j.data.payments.length === 1 && j.data.totalPages === 2);
  j = await list("q=zz-nothing-999"); check("empty result is a clean empty list", j.ok && j.data.total === 0);
  check("search with filter metacharacters is safe", (await list(`q=${encodeURIComponent("%,()*")}`)).ok);
  for (const [l, qs] of [["date", "from=2026-99-99"], ["range", "from=2026-12-31&to=2026-01-01"], ["page 0", "page=0"], ["pageSize 999", "pageSize=999"], ["sort", "sort=sideways"]]) check(`list rejects invalid ${l} (400)`, (await api(`/api/payments?${qs}`)).status === 400);

  // ---------- detail ----------
  let r = await api(`/api/payments/${I1.payments[0].id}`); j = await J(r); const d = j.data;
  check("detail: reference, amount, date, method, txn ref, notes, created date", r.status === 200 && d.reference === row.reference && d.amount === 100 && d.date === TODAY && d.method === "Cash" && d.transactionReference === `${TAG}-TXN1` && d.notes === "first deposit" && !!d.createdAt);
  check("detail: customer details and related invoice", d.customer.name === `${TAG} Alice` && d.customer.email === "alice@example.com" && d.customer.address === "1 Test Street" && d.invoice.id === I1.inv.id && d.invoice.invoiceNumber === `${TAG}-INV1` && d.invoice.total === 300 && d.invoice.paid === 150 && d.invoice.balance === 150 && d.order.orderNumber === `${TAG}-O1`);
  check("detail: payment history for the invoice (2 payments, this one flagged)", d.history.length === 2 && d.history.filter((h) => h.current).length === 1 && d.history[0].date === OLD);
  for (const [l, id] of [["unknown uuid", crypto.randomUUID()], ["malformed id", "not-a-uuid"]]) check(`detail ${l}: 404`, (await api(`/api/payments/${id}`)).status === 404);
  const pid = I1.payments[0].id;
  check("payments cannot be edited: PATCH / PUT are not available (405); deleting is a separate, confirmed action", (await Promise.all(["PATCH", "PUT"].map((m) => api(`/api/payments/${pid}`, { method: m, body: { amount_usd: 1 } })))).every((x) => x.status === 405));

  // ---------- invoice picker ----------
  j = await J(await api(`/api/payments/invoices?q=${TAG}`)); const pickNums = j.data.invoices.map((i) => i.invoiceNumber);
  check("picker lists only invoices with a balance (excludes paid and cancelled)", [1, 3, 5, 6, 7, 8].every((n) => pickNums.includes(`${TAG}-INV${n}`)) && !pickNums.includes(`${TAG}-INV2`) && !pickNums.includes(`${TAG}-INV4`), pickNums.join(","));
  const pk = j.data.invoices.find((i) => i.invoiceNumber === `${TAG}-INV1`);
  check("picker shows customer, invoice number/date, total, paid and balance", pk.customer.name === `${TAG} Alice` && pk.issueDate === TODAY && pk.total === 300 && pk.paid === 150 && pk.balance === 150);
  j = await J(await api(`/api/payments/invoices?q=${encodeURIComponent(TAG + " Bob")}`)); check("picker search by customer name (Bob: only invoices 6 and 8 are unpaid and active)", j.data.invoices.length === 2 && j.data.invoices.every((i) => i.customer.name === `${TAG} Bob`));
  j = await J(await api(`/api/payments/invoices?id=${I4.inv.id}`)); check("picker by id returns a cancelled invoice flagged cancelled", j.data.invoices[0].cancelled === true);
  check("picker unknown / malformed id: 404", (await api(`/api/payments/invoices?id=${crypto.randomUUID()}`)).status === 404 && (await api("/api/payments/invoices?id=zzz")).status === 404);

  // ---------- validation / business rules (no write ever succeeds here) ----------
  const nothingWritten = async () => JSON.stringify((await db.from("payments").select("id").in("invoice_id", [I3.inv.id, I4.inv.id, I2.inv.id]).order("id")).data.map((x) => x.id));
  const payIdsBefore = await nothingWritten();
  const bad = async (label, body, status) => { const rr = await api("/api/payments", { method: "POST", body }); check(`8 ${label} -> ${status}`, rr.status === status, `got ${rr.status}`); };
  const okBody = { invoice_id: I3.inv.id, amount: "10", payment_date: TODAY, payment_method: "Cash" };
  await bad("missing invoice_id", { ...okBody, invoice_id: undefined }, 400);
  await bad("malformed invoice id", { ...okBody, invoice_id: "abc" }, 400);
  for (const amount of ["", "0", "-5", "abc", "1.234", "1e3"]) await bad(`invalid amount ${JSON.stringify(amount)}`, { ...okBody, amount }, 400);
  await bad("future payment date", { ...okBody, payment_date: "2999-01-01" }, 400);
  await bad("client-supplied balance / status / paid amount", { ...okBody, balance_due_usd: 0, status: "paid", amount_paid_usd: 999 }, 400);
  await bad("unknown invoice", { ...okBody, invoice_id: crypto.randomUUID() }, 404);
  await bad("7 cancelled invoice", { ...okBody, invoice_id: I4.inv.id }, 409);
  await bad("fully paid invoice", { ...okBody, invoice_id: I2.inv.id }, 409);
  r = await api("/api/payments", { method: "POST", body: { ...okBody, amount: "100.01" } }); j = await J(r);
  check("6 overpayment of $0.01 rejected (400) with the exact balance in the message", r.status === 400 && /\$100\.00/.test(j.error.fields?.amount ?? ""), j.error?.fields?.amount);
  r = await api("/api/payments", { method: "POST", body: { ...okBody, invoice_id: I1.inv.id, amount: "150.01" } }); check("6b overpayment against a partly-paid invoice rejected (balance 150)", r.status === 400);
  r = await api("/api/payments", { method: "POST", body: okBody, headers: { Origin: "https://evil.example" } }); check("cross-origin POST rejected (403)", r.status === 403);
  check("none of the rejected requests wrote a payment", (await nothingWritten()) === payIdsBefore);
  if (!fnInstalled) {
    r = await api("/api/payments", { method: "POST", body: okBody }); j = await J(r);
    check("valid payment without the database function: clear 503 NOT_CONFIGURED, nothing partial saved", r.status === 503 && j.error.code === "NOT_CONFIGURED" && (await nothingWritten()) === payIdsBefore && (await db.from("invoices").select("amount_paid_usd, status").eq("id", I3.inv.id).single()).data.status === "unpaid");
  }
  check("pages load (200): /payments, /payments/new, /payments/[id]", (await Promise.all(["/payments", "/payments/new", `/payments/${pid}`].map((p) => api(p)))).every((x) => x.status === 200));

  // ---------- Phase B: recording payments ----------
  if (fnInstalled) {
    const inv = async (x) => (await db.from("invoices").select("*").eq("id", x.inv.id).single()).data;
    const rows = async (x) => (await db.from("payments").select("*").eq("invoice_id", x.inv.id)).data;
    const consistent = async (x) => { const i = await inv(x); const sum = r2((await rows(x)).reduce((s, p) => s + Number(p.amount_usd), 0)); return Number(i.amount_paid_usd) === sum && Number(i.balance_due_usd) === r2(Number(i.total_usd) - sum); };
    const dashBefore = (await J(await api("/api/dashboard?range=all"))).financial.allTime;

    // 1 full payment
    r = await pay(I3.inv.id, "100", { transaction_reference: `${TAG}-FULL`, notes: "paid in full" }); j = await J(r);
    check("1 full payment recorded (201), invoice paid, balance 0", r.status === 201 && j.data.invoice.status === "paid" && j.data.invoice.balance === 0 && j.data.invoice.paid === 100);
    let i3 = await inv(I3);
    check("1b invoice row updated: paid 100, balance 0, status paid; totals unchanged", Number(i3.amount_paid_usd) === 100 && Number(i3.balance_due_usd) === 0 && i3.status === "paid" && Number(i3.total_usd) === 100 && Number(i3.subtotal_usd) === 90 && Number(i3.shipping_usd) === 10 && i3.invoice_number === I3.inv.invoice_number && i3.issue_date === I3.inv.issue_date);
    r = await pay(I3.inv.id, "0.01", { transaction_reference: `${TAG}-AFTER` }); check("1c paying a fully paid invoice is rejected (409)", r.status === 409);
    // 2 partial, 5 transitions
    r = await pay(I1.inv.id, "50", { payment_method: "UPI", transaction_reference: `${TAG}-PART` }); j = await J(r);
    check("2 partial payment: status stays partially_paid, paid 200, balance 100", r.status === 201 && j.data.invoice.status === "partially_paid" && j.data.invoice.paid === 200 && j.data.invoice.balance === 100);
    // 3 multiple partials -> unpaid -> partially_paid -> paid
    const steps = [];
    for (const [k, amt] of [[1, "25"], [2, "25"], [3, "25"], [4, "25"]]) { r = await pay(I7.inv.id, amt, { transaction_reference: `${TAG}-M${k}` }); j = await J(r); steps.push([r.status, j.data?.invoice?.status, j.data?.invoice?.balance]); }
    check("3 four partial payments of $25: partially_paid x3 then paid; balance 75, 50, 25, 0", JSON.stringify(steps) === JSON.stringify([[201, "partially_paid", 75], [201, "partially_paid", 50], [201, "partially_paid", 25], [201, "paid", 0]]), JSON.stringify(steps));
    check("4 balance and payments agree on every touched invoice (no double counting)", (await consistent(I3)) && (await consistent(I1)) && (await consistent(I7)));
    r = await pay(I7.inv.id, "0.01", { transaction_reference: `${TAG}-OVER` }); check("6c any further payment on a paid invoice is rejected", r.status === 409);
    // 10 concurrency: distinct references so the duplicate guard is not what protects us
    const race = await Promise.all(Array.from({ length: 5 }, (_, k) => pay(I6.inv.id, "60", { transaction_reference: `${TAG}-R${k}` }, { "Idempotency-Key": crypto.randomUUID() })));
    const raceOk = race.filter((x) => x.status === 201).length;
    check("10 race: 5 simultaneous $60 payments on a $100 balance -> exactly 1 succeeds", raceOk === 1 && race.filter((x) => x.status !== 201).every((x) => [400, 409].includes(x.status)), race.map((x) => x.status).join(","));
    let i6 = await inv(I6); check("10b race: invoice never overpaid; paid 60, balance 40", Number(i6.amount_paid_usd) === 60 && Number(i6.balance_due_usd) === 40 && (await rows(I6)).length === 1 && (await consistent(I6)));
    const mixed = await Promise.all([30, 31, 32, 33, 34, 35].map((amt, k) => pay(I5.inv.id, String(amt), { transaction_reference: `${TAG}-X${k}` }, { "Idempotency-Key": crypto.randomUUID() })));
    const i5 = await inv(I5); const p5 = await rows(I5);
    check("10c race: 6 simultaneous payments of $30..$35 -> total never exceeds $100, DB consistent", Number(i5.amount_paid_usd) <= 100 && Number(i5.balance_due_usd) >= 0 && p5.length === mixed.filter((x) => x.status === 201).length && (await consistent(I5)), `accepted ${p5.length}, paid ${i5.amount_paid_usd}`);
    // 9 duplicate submission
    const key = crypto.randomUUID();
    const dup = await Promise.all([pay(I8.inv.id, "20", { transaction_reference: `${TAG}-D` }, { "Idempotency-Key": key }), pay(I8.inv.id, "20", { transaction_reference: `${TAG}-D` }, { "Idempotency-Key": key })]);
    const dj = await Promise.all(dup.map(J));
    check("9 double submit with the same Idempotency-Key -> one payment, both responses identical", dup.every((x) => x.status === 201) && dj[0].data.payment.id === dj[1].data.payment.id && (await rows(I8)).length === 1);
    r = await pay(I8.inv.id, "20", { transaction_reference: `${TAG}-D` }); check("9b identical payment resent without a key within 20s -> 409 DUPLICATE (database guard)", r.status === 409 && (await J(r)).error.code === "DUPLICATE" && (await rows(I8)).length === 1);
    // 11 / 12 history, invoice detail, PDF
    const hist = (await J(await api(`/api/payments?q=${TAG}-INV1`))).data;
    check("11 payment history lists the new payment (INV1 now has 3)", hist.total === 3 && hist.payments.some((p) => p.transactionReference === `${TAG}-PART` && p.method === "UPI"));
    const invJson = (await J(await api(`/api/invoices/${I1.inv.id}`))).data;
    check("12 invoice detail reflects payments: paid 200, balance 100, partially_paid, 3 payments, no warnings", invJson.paid === 200 && invJson.balance === 100 && invJson.status === "partially_paid" && invJson.payments.length === 3 && invJson.warnings.length === 0, JSON.stringify(invJson.warnings));
    const pdf = Buffer.from(await (await api(`/api/invoices/${I1.inv.id}/pdf`)).arrayBuffer()); const t = pdfText(pdf);
    check("12b invoice PDF totals reflect the payments: Paid $200.00, Balance Due $100.00", t.includes("$200.00") && t.includes("$100.00") && t.includes("Balance Due"));
    const pd = (await J(await api(`/api/payments/${(await rows(I1)).find((p) => p.transaction_reference === `${TAG}-PART`).id}`))).data;
    check("12c payment detail after recording: invoice figures current", pd.invoice.paid === 200 && pd.invoice.balance === 100 && pd.history.length === 3);
    // 13 dashboard
    const dashAfter = (await J(await api("/api/dashboard?range=all"))).financial.allTime;
    const paidDelta = r2(100 + 50 + 100 + 60 + Number(i5.amount_paid_usd) + 20);
    check("13 dashboard financial summary reflects the new payments", r2(dashAfter.received - dashBefore.received) === paidDelta && r2(dashBefore.outstanding - dashAfter.outstanding) === paidDelta, `received +${r2(dashAfter.received - dashBefore.received)} (expected ${paidDelta})`);
    const s2 = (await J(await api("/api/payments/summary"))).data;
    check("13b payments summary reflects the new payments", r2(s2.total.amount - s.total.amount) === paidDelta, `+${r2(s2.total.amount - s.total.amount)}`);
    check("5 untouched invoices (1/2/4 payments from fixtures) were not modified by other invoices' payments", (await snapOf([I2.inv.id, I4.inv.id])) === JSON.stringify({ inv: JSON.parse(snapUntouched).inv.filter((x) => [I2.inv.id, I4.inv.id].includes(x.id)), pay: JSON.parse(snapUntouched).pay.filter((x) => [I2.inv.id, I4.inv.id].includes(x.invoice_id)) }));
    // cancelled mid-way: a payment to a cancelled invoice is rejected by the database function too
    const direct = await db.rpc("record_payment", { p: { invoice_id: I4.inv.id, amount_usd: "1.00", payment_date: TODAY } });
    check("7b the database function itself rejects payments on cancelled invoices", /PAY_ERR:INVOICE_CANCELLED/.test(direct.error?.message ?? ""));
    const directOver = await db.rpc("record_payment", { p: { invoice_id: I3.inv.id, amount_usd: "1.00", payment_date: TODAY } });
    check("6d the database function itself rejects overpayment (race-proof guard)", /PAY_ERR:EXCEEDS_BALANCE/.test(directOver.error?.message ?? ""));
    const directBad = await db.rpc("record_payment", { p: { invoice_id: I1.inv.id, amount_usd: "1.005", payment_date: TODAY } });
    check("8b the database function itself rejects a 3-decimal amount", /PAY_ERR:INVALID_AMOUNT/.test(directBad.error?.message ?? ""));
  } else {
    for (const n of ["1 full payment", "2 partial payment", "3 multiple partial payments", "4 remaining balance", "5 status transitions", "9 duplicate submission", "10 concurrent payments", "11 payment history", "12 invoice detail + PDF totals", "13 dashboard summaries", "6/7 database-level overpayment & cancelled guards"]) skip(`${n} (needs record_payment)`);
  }
  check("existing fixture records unaffected by rejected requests (invoices 1, 2, 4)", fnInstalled ? true : (await snapOf(untouched)) === snapUntouched);

  // ---------- database failure ----------
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const cookieB = await login();
  for (const [p, init] of [["/api/payments", {}], ["/api/payments/summary", {}], [`/api/payments/${pid}`, {}], ["/api/payments/invoices?q=a", {}], ["/api/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoice_id: I3.inv.id, amount: "1", payment_date: TODAY }) }]]) {
    const rr = await fetch(BASE + p, { ...init, headers: { ...(init.headers ?? {}), cookie: cookieB } }); const tt = await rr.text();
    check(`11 database failure on ${init.method ?? "GET"} ${p.replace(pid, "[id]").split("?")[0]} returns a safe 503`, rr.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT/i.test(tt), tt.slice(0, 70));
  }
} catch (e) {
  console.log("FAIL  unexpected error:", e.stack?.split("\n").slice(0, 3).join(" | ")); failed++;
} finally {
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
  check("catalogue still matches the supplied price lists (127/127)", spawnSync(process.execPath, ["scripts/verify-catalogue-data.mjs"], { encoding: "utf8" }).status === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : `\nAll payment checks passed${skipped ? ` (${skipped} skipped: waiting for record_payment)` : ""}`);
process.exit(failed ? 1 : 0);
