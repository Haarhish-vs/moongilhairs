// Feature 07 checks (invoice list / detail / edit / PDF) against the real Supabase project.
// Test rows are inserted directly with clearly marked "ZZ-TEST" numbers and ALL are deleted at the end;
// any catalogue price touched is restored exactly. Existing real data is never modified.
import fs from "node:fs";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const info = (msg) => console.log(`INFO  ${msg}`);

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
const pdfText = (buf) => [...buf.toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join("\n");
const pdfPages = (buf) => (buf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;

const before0 = await countsOf();
const custIds = [];
let priceRestore = null;
let server = start();
try {
  await ready();
  const cookie = await login();
  const api = (path, { method = "GET", body, headers = {}, auth = true } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const J = (r) => r.json();

  // ---------- fixtures ----------
  const mkCust = async (name, phone, extra = {}) => { const { data } = await db.from("customers").insert({ name: `${TAG} ${name}`, phone, ...extra }).select().single(); custIds.push(data.id); return data; };
  const custA = await mkCust("Alice", "+1 555 0101", { email: "alice@example.com", address: "1 Test Street", country: "USA" });
  const custB = await mkCust("Bob", "5550202");
  const prices = (await db.from("hair_prices").select("id, category_id, subtype, length_label, unit, price_usd, hair_categories(name, slug)").eq("is_active", true)).data;
  const find = (slug, subtype, len, unit) => prices.find((p) => p.hair_categories.slug === slug && p.subtype === subtype && p.length_label === len && p.unit === unit);
  const bundleWavy16 = find("raw-double-drawn-hair", "Curly (Wavy & Curly)", "16", "bundle"); // $90
  const kgStraight20 = find("raw-double-drawn-hair", "Straight", "20", "kg");               // $1,050
  const single16 = find("single-drawn-hair", "Straight & Wavy", "16", "100g_piece");        // $65

  const mkItem = (orderId, p, style, qty) => ({ order_id: orderId, category_id: p.category_id, hair_price_id: p.id, item_description: `${p.hair_categories.name} - ${style} - ${p.length_label}"`, subtype: p.subtype, length_label: p.length_label, unit: p.unit, quantity: qty, unit_price_usd: p.price_usd, line_total_usd: Math.round(qty * Number(p.price_usd) * 100) / 100 });
  async function mkInvoice({ n, customer, date, due, status, paid = 0, shipping = 25, items, invStatus }) {
    const { data: o } = await db.from("orders").insert({ order_number: `${TAG}-O${n}`, customer_id: customer.id, order_date: date, status }).select().single();
    await db.from("order_items").insert(items.map(([p, style, qty]) => mkItem(o.id, p, style, qty)));
    const subtotal = items.reduce((s, [p, , qty]) => s + Math.round(qty * Number(p.price_usd) * 100), 0) / 100;
    const total = Math.round((subtotal + shipping) * 100) / 100;
    const st = invStatus ?? (paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partially_paid");
    const { data: inv, error } = await db.from("invoices").insert({ invoice_number: `${TAG}-INV${n}`, order_id: o.id, issue_date: date, due_date: due, currency: "USD", subtotal_usd: subtotal, shipping_usd: shipping, total_usd: total, amount_paid_usd: paid, balance_due_usd: Math.round((total - paid) * 100) / 100, status: st, terms_and_notes: "Thanks for your business." }).select().single();
    if (error) throw new Error("fixture insert failed: " + error.message);
    if (paid > 0) await db.from("payments").insert({ invoice_id: inv.id, amount_usd: paid, payment_date: date, payment_method: "Bank transfer" });
    return { o, inv, subtotal, total };
  }
  // A: partially paid, 3 items.  B: paid in full.  C: unpaid.  D: cancelled.  E: 45 items (multi-page).
  const A = await mkInvoice({ n: 1, customer: custA, date: "2026-12-20", due: "2026-12-27", status: "pending", paid: 500, items: [[bundleWavy16, "Wavy", 3], [kgStraight20, "Straight", 1.5], [single16, "Straight", 2]] });
  const B = await mkInvoice({ n: 2, customer: custB, date: "2026-11-05", due: "2026-11-12", status: "completed", paid: 270 + 25, items: [[bundleWavy16, "Curly", 3]] });
  const C = await mkInvoice({ n: 3, customer: custA, date: "2026-12-21", due: "2026-12-28", status: "confirmed", items: [[single16, "Straight", 4]] });
  const D = await mkInvoice({ n: 4, customer: custB, date: "2026-12-10", due: "2026-12-17", status: "cancelled", items: [[kgStraight20, "Straight", 2]], invStatus: "cancelled" });
  const E = await mkInvoice({ n: 5, customer: custB, date: "2026-12-19", due: "2026-12-26", status: "pending", paid: 100, items: Array.from({ length: 45 }, (_, i) => [bundleWavy16, ["Straight", "Wavy", "Curly"][i % 3], 1 + (i % 5)]) });
  const mine = [A, B, C, D, E];
  const snap = async () => JSON.stringify({
    inv: (await db.from("invoices").select("*").in("id", mine.map((m) => m.inv.id)).order("id")).data,
    pay: (await db.from("payments").select("*").in("invoice_id", mine.map((m) => m.inv.id)).order("id")).data,
    items: (await db.from("order_items").select("*").in("order_id", mine.map((m) => m.o.id)).order("id")).data,
    ord: (await db.from("orders").select("*").in("id", mine.map((m) => m.o.id)).order("id")).data,
  });
  const snapBefore = await snap();
  const list = async (qs) => J(await api(`/api/invoices?${qs}`));

  // ---------- 20 unauthorized ----------
  const un = await Promise.all([
    api("/api/invoices", { auth: false }), api(`/api/invoices/${A.inv.id}`, { auth: false }), api(`/api/invoices/${A.inv.id}/pdf`, { auth: false }),
    api(`/api/invoices/${A.inv.id}`, { method: "PATCH", body: { due_date: "2026-12-30" }, auth: false }),
  ]);
  check("20 unauthorized API requests rejected (401 x4, PDF included)", un.every((r) => r.status === 401), un.map((r) => r.status).join(","));
  const unp = await Promise.all(["/invoices", `/invoices/${A.inv.id}`].map((p) => fetch(BASE + p, { redirect: "manual" })));
  check("unauthenticated invoice pages redirect to /login", unp.every((r) => r.status >= 300 && r.status < 400));
  check("unauthorized PDF response contains no PDF data", !(await un[2].text()).includes("%PDF"));

  // ---------- 1-4 list ----------
  let j = await list(`q=${TAG}`);
  check("1 list loads active invoices (4; the cancelled one is separate)", j.ok && j.data.total === 4 && !j.data.invoices.some((i) => i.id === D.inv.id), `total ${j.data?.total}`);
  const byNum = Object.fromEntries(j.data.invoices.map((i) => [i.invoiceNumber, i]));
  const LA = byNum[`${TAG}-INV1`];
  check("list row: customer, dates, total, paid, balance, status, order", LA.customer.name === `${TAG} Alice` && LA.issueDate === "2026-12-20" && LA.dueDate === "2026-12-27" && LA.total === A.total && LA.paid === 500 && LA.balance === Math.round((A.total - 500) * 100) / 100 && LA.status === "partially_paid" && LA.order.orderNumber === `${TAG}-O1`);
  const expectInvoiced = Math.round((A.total + B.total + C.total + E.total) * 100) / 100;
  check("summary totals cover the 4 active invoices only (cancelled excluded)", j.data.summary.count === 4 && j.data.summary.invoiced === expectInvoiced && j.data.summary.received === 500 + 295 + 100 && j.data.summary.outstanding === Math.round((expectInvoiced - 895) * 100) / 100, JSON.stringify(j.data.summary));
  j = await list(`q=${TAG}-INV3`); check("2 search by invoice number", j.data.total === 1 && j.data.invoices[0].invoiceNumber === `${TAG}-INV3`);
  j = await list(`q=${encodeURIComponent(TAG + " Bob")}`); check("3 search by customer name (Bob: invoices 2 and 5; the cancelled one is excluded)", j.data.total === 2 && j.data.invoices.every((i) => i.customer.name === `${TAG} Bob`));
  j = await list(`q=${TAG}&status=paid`); check("4 filter paid", j.data.total === 1 && j.data.invoices[0].invoiceNumber === `${TAG}-INV2`);
  j = await list(`q=${TAG}&status=partially_paid`); check("filter partially paid (invoices 1 and 5)", j.data.total === 2 && j.data.invoices.every((i) => i.status === "partially_paid"));
  j = await list(`q=${TAG}&status=unpaid`); check("filter unpaid", j.data.total === 1 && j.data.invoices[0].invoiceNumber === `${TAG}-INV3`);
  j = await list(`q=${TAG}&view=cancelled`); check("cancelled invoices are listed separately", j.data.total === 1 && j.data.invoices[0].invoiceNumber === `${TAG}-INV4` && j.data.summary === null);
  j = await list(`q=${TAG}&from=2026-12-01&to=2026-12-31`); check("date range (December: invoices 1, 3, 5)", j.data.total === 3);
  j = await list(`q=${TAG}&from=2026-12-21`); check("date filter inclusive of start", j.data.total === 1 && j.data.invoices[0].invoiceNumber === `${TAG}-INV3`);
  j = await list(`q=${TAG}&sort=newest`); const n1 = j.data.invoices.map((i) => i.issueDate);
  j = await list(`q=${TAG}&sort=oldest`); const n2 = j.data.invoices.map((i) => i.issueDate);
  check("sort newest / oldest", JSON.stringify(n1) === JSON.stringify([...n1].sort().reverse()) && JSON.stringify(n2) === JSON.stringify([...n2].sort()) && n1[0] === "2026-12-21" && n2[0] === "2026-11-05");
  j = await list(`q=${TAG}&pageSize=3&page=2`); check("pagination (page 2: 1 row of 4)", j.data.invoices.length === 1 && j.data.totalPages === 2 && j.data.total === 4);
  j = await list("q=zz-nothing-matches-999"); check("empty result is a clean empty list", j.ok && j.data.total === 0 && j.data.invoices.length === 0);
  j = await list(`q=${encodeURIComponent("%,()*")}`); check("search with filter metacharacters is safe (200)", j.ok);
  for (const [label, qs] of [["status cancelled", "status=cancelled"], ["status unknown", "status=refunded"], ["date", "from=2026-99-99"], ["range", "from=2026-12-31&to=2026-01-01"], ["page 0", "page=0"], ["pageSize 999", "pageSize=999"], ["sort", "sort=sideways"], ["view+status", "view=cancelled&status=paid"]]) {
    check(`rejects invalid ${label} (400)`, (await api(`/api/invoices?${qs}`)).status === 400);
  }

  // ---------- 5-14 detail ----------
  let r = await api(`/api/invoices/${A.inv.id}`); j = await J(r); const d = j.data;
  check("5 detail loads", r.status === 200 && d.invoiceNumber === `${TAG}-INV1` && d.order.orderNumber === `${TAG}-O1` && d.issueDate === "2026-12-20" && d.dueDate === "2026-12-27" && d.currency === "USD" && d.termsAndNotes === "Thanks for your business.");
  check("6 customer details", d.customer.id === custA.id && d.customer.name === `${TAG} Alice` && d.customer.phone === "+1 555 0101" && d.customer.email === "alice@example.com" && d.customer.address === "1 Test Street" && d.customer.country === "USA");
  const di = (len, unit) => d.items.find((i) => i.length === len && i.unit === unit);
  check("7 items: description pieces, units and quantities", d.items.length === 3 && di("16", "bundle").quantity === 3 && di("16", "bundle").style === "Wavy" && di("16", "bundle").category === "Raw Double Drawn Hair" && di("20", "kg").quantity === 1.5 && di("16", "100g_piece").quantity === 2);
  check("8 saved unit prices: $90, $1,050, $65", di("16", "bundle").unitPrice === 90 && di("20", "kg").unitPrice === 1050 && di("16", "100g_piece").unitPrice === 65 && di("16", "bundle").lineTotal === 270 && di("20", "kg").lineTotal === 1575 && di("16", "100g_piece").lineTotal === 130);
  check("9 subtotal 270+1575+130 = 1,975", d.subtotal === 1975);
  check("10 shipping 25", d.shipping === 25);
  check("11 total 2,000", d.total === 2000);
  check("12 paid 500 (matches the one payment, not double counted)", d.paid === 500 && d.payments.length === 1 && d.payments[0].amount === 500);
  check("13 balance 1,500", d.balance === 1500);
  check("14 status partially_paid and no integrity warnings", d.status === "partially_paid" && d.warnings.length === 0, JSON.stringify(d.warnings));
  j = await J(await api(`/api/invoices/${B.inv.id}`)); check("paid invoice: status paid, balance 0", j.data.status === "paid" && j.data.balance === 0 && j.data.warnings.length === 0);
  j = await J(await api(`/api/invoices/${C.inv.id}`)); check("unpaid invoice: status unpaid, balance = total, no payments", j.data.status === "unpaid" && j.data.balance === j.data.total && j.data.payments.length === 0);
  j = await J(await api(`/api/invoices/${D.inv.id}`)); check("cancelled invoice flagged cancelled and locked from editing", j.data.cancelled === true && j.data.editing.dueDate === false);
  // historical prices must not follow the catalogue
  priceRestore = (await db.from("hair_prices").select("id, price_usd, updated_at").eq("id", bundleWavy16.id).single()).data;
  await db.from("hair_prices").update({ price_usd: 999 }).eq("id", bundleWavy16.id);
  j = await J(await api(`/api/invoices/${A.inv.id}`));
  check("8b invoice prices unchanged after the catalogue price became $999", di.call(null, "16", "bundle") && j.data.items.find((i) => i.length === "16" && i.unit === "bundle").unitPrice === 90 && j.data.total === 2000);
  const pdfWhile999 = Buffer.from(await (await api(`/api/invoices/${A.inv.id}/pdf`)).arrayBuffer());
  check("8c PDF also uses the saved price ($90.00, never $999.00)", pdfText(pdfWhile999).includes("$90.00") && !pdfText(pdfWhile999).includes("$999.00"));
  await db.from("hair_prices").update({ price_usd: priceRestore.price_usd, updated_at: priceRestore.updated_at }).eq("id", priceRestore.id);
  priceRestore = null;

  for (const [label, id] of [["unknown uuid", crypto.randomUUID()], ["malformed id", "not-a-uuid"]]) {
    const rs = await Promise.all([api(`/api/invoices/${id}`), api(`/api/invoices/${id}/pdf`), api(`/api/invoices/${id}`, { method: "PATCH", body: { due_date: "2026-12-30" } })]);
    check(`${label}: detail / PDF / PATCH all 404`, rs.every((x) => x.status === 404), rs.map((x) => x.status).join(","));
  }

  // ---------- PATCH: only safe fields ----------
  r = await api(`/api/invoices/${A.inv.id}`, { method: "PATCH", body: { due_date: "2026-12-31" } }); j = await J(r);
  check("due date edit saved and persisted", r.status === 200 && j.data.dueDate === "2026-12-31" && (await db.from("invoices").select("due_date").eq("id", A.inv.id).single()).data.due_date === "2026-12-31");
  r = await api(`/api/invoices/${A.inv.id}`, { method: "PATCH", body: { terms_and_notes: "  Net 7  " } }); j = await J(r);
  check("terms edit saved (trimmed)", r.status === 200 && j.data.termsAndNotes === "Net 7");
  r = await api(`/api/invoices/${A.inv.id}`, { method: "PATCH", body: { due_date: "2026-12-01" } }); j = await J(r);
  check("due date before the invoice date refused (400)", r.status === 400 && /before/i.test(j.error.message));
  for (const [label, body] of [["total", { total_usd: 1 }], ["paid", { amount_paid_usd: 0 }], ["balance", { balance_due_usd: 0 }], ["status", { status: "paid" }], ["invoice number", { invoice_number: "INV00001" }], ["issue date", { issue_date: "2020-01-01" }], ["order link", { order_id: crypto.randomUUID() }], ["currency", { currency: "GBP" }], ["empty body", {}], ["bad date", { due_date: "2026-02-31" }]]) {
    check(`unsafe/invalid edit rejected: ${label} (400)`, (await api(`/api/invoices/${A.inv.id}`, { method: "PATCH", body })).status === 400);
  }
  r = await api(`/api/invoices/${D.inv.id}`, { method: "PATCH", body: { due_date: "2026-12-30" } }); j = await J(r);
  check("cancelled invoice cannot be edited (409 LOCKED)", r.status === 409 && j.error.code === "LOCKED");
  r = await api(`/api/invoices/${A.inv.id}`, { method: "PATCH", body: { due_date: "2026-12-30" }, headers: { Origin: "https://evil.example" } }); check("cross-origin edit rejected (403)", r.status === 403);
  // put A back to its original due date / terms so the "unchanged" comparison below is exact
  await db.from("invoices").update({ due_date: "2026-12-27", terms_and_notes: "Thanks for your business." }).eq("id", A.inv.id);
  const afterEdit = JSON.parse(await snap());
  const strip = (s) => JSON.parse(s).inv.map(({ updated_at, ...rest }) => rest);
  check("21 money, status, number, payments and items untouched by every edit", JSON.stringify(afterEdit.pay) === JSON.stringify(JSON.parse(snapBefore).pay) && JSON.stringify(afterEdit.items) === JSON.stringify(JSON.parse(snapBefore).items) && JSON.stringify(afterEdit.inv.map(({ updated_at, ...x }) => x)) === JSON.stringify(strip(snapBefore)));

  // ---------- 15-18 PDF ----------
  r = await api(`/api/invoices/${A.inv.id}/pdf`); const buf = Buffer.from(await r.arrayBuffer()); const t = pdfText(buf);
  check("15 PDF downloads (200, application/pdf, real %PDF file)", r.status === 200 && r.headers.get("content-type") === "application/pdf" && buf.subarray(0, 5).toString() === "%PDF-" && buf.length > 5000, `${buf.length} bytes`);
  check("PDF preview is inline with the meaningful filename", /^inline; filename="ZZ-TEST-[0-9A-F]+-INV1-MOONGILHAIRS\.pdf"$/.test(r.headers.get("content-disposition") ?? ""), r.headers.get("content-disposition"));
  r = await api(`/api/invoices/${A.inv.id}/pdf?download=1`); await r.arrayBuffer();
  check("download variant is an attachment", /^attachment; filename=".*-MOONGILHAIRS\.pdf"$/.test(r.headers.get("content-disposition") ?? ""));
  check("PDF content: INVOICE, BILL TO, customer, invoice number, dates", ["INVOICE", "BILL TO", `${TAG} Alice`, "1 Test Street", "+1 555 0101", "alice@example.com", `${TAG}-INV1`, "20/12/26", "27/12/26", "INVOICE #", "DUE DATE"].every((s) => t.includes(s)));
  check("PDF items table: header, descriptions, qty, saved price, amount", ["Description", "QTY", "Price", "Amount", 'Raw Double Drawn Hair - Wavy 16" (Per bundle)', 'Raw Double Drawn Hair - Straight 20" (Per kg)', 'Single Drawn Hair - Straight 16" (Per 100g piece)', "$90.00", "$270.00", "$1,050.00", "$1,575.00", "$65.00", "$130.00"].every((s) => t.includes(s)));
  check("PDF totals: qty 6.50, subtotal $1,975.00, shipping $25.00, total $2,000.00, paid $500.00, balance $1,500.00", ["Total Quantity", "6.50", "Subtotal", "$1,975.00", "Shipping", "$25.00", "$2,000.00", "Paid", "$500.00", "Balance Due", "$1,500.00"].every((s) => t.includes(s)));
  check("PDF footer: Terms or Notes", t.includes("Terms or Notes") && t.includes("Thanks for your business."));
  check("18 PDF is USD only (no GBP, pound, euro)", t.includes("$") && !/GBP|£|\u00a3|EUR|€|USD\s*\d/.test(t));
  const biz = (await db.from("business_settings").select("*").limit(1).single()).data;
  check("business details come only from business_settings (nothing invented)", t.includes(biz.business_name) && (biz.address ? true : !/Directors|kodambakkam|chennai/i.test(t)) && (biz.email ? true : !/@gmail/i.test(t.replace("alice@example.com", ""))), `configured: address=${!!biz.address} phone=${!!biz.phone} email=${!!biz.email} website=${!!biz.website}`);
  check("single-page invoice is exactly 1 A4 page", pdfPages(buf) === 1);
  r = await api(`/api/invoices/${E.inv.id}/pdf`); const big = Buffer.from(await r.arrayBuffer()); const bt = pdfText(big);
  check("17 multi-page: 45 items -> 2+ pages, header repeated, totals + balance + terms present, page numbers", pdfPages(big) >= 2 && (bt.match(/^Description$/gm) ?? []).length >= pdfPages(big) - 1 && bt.includes("Balance Due") && bt.includes("Terms or Notes") && bt.includes(`Page ${pdfPages(big)} of ${pdfPages(big)}`), `${pdfPages(big)} pages`);
  const e = (await J(await api(`/api/invoices/${E.inv.id}`))).data;
  check("multi-page PDF shows the same total as the invoice", bt.includes(new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(e.total)) && e.warnings.length === 0, `total ${e.total}`);
  check("21b generating PDFs and reading invoices changed no record", JSON.stringify(JSON.parse(await snap()).pay) === JSON.stringify(JSON.parse(snapBefore).pay) && JSON.stringify((await db.from("invoices").select("*").in("id", mine.map((m) => m.inv.id)).order("id")).data.map(({ updated_at, ...x }) => x)) === JSON.stringify(strip(snapBefore)));

  // ---------- pages / numbering ----------
  const pages = await Promise.all(["/invoices", `/invoices/${A.inv.id}`, `/orders/${A.o.id}`].map(async (p) => [p, (await api(p)).status]));
  check("pages load (200): /invoices, invoice detail, order detail", pages.every(([, s]) => s === 200));
  const od = (await J(await api(`/api/orders/${A.o.id}`))).data;
  check("order detail links to its invoice", od.invoice?.id === A.inv.id);
  const sql = fs.readFileSync("docs/sql/001_create_order_with_invoice.sql", "utf8");
  check("22 numbering design: sequence from 67, nextval (no MAX+1, no client counter)", /invoice_number_seq[^;]*start with 67/i.test(sql) && /nextval\('public\.invoice_number_seq'\)/.test(sql) && !/max\s*\(\s*invoice_number/i.test(sql));
  // Is there a DB-level UNIQUE on invoice_number? (informational; test rows only, removed afterwards)
  const dupNo = `${TAG}-DUP`;
  // two DIFFERENT orders, same invoice number, so only an invoice_number constraint could refuse the second
  const o1 = (await db.from("orders").insert({ order_number: `${TAG}-OD1`, customer_id: custA.id, order_date: "2026-12-21", status: "pending" }).select("id").single()).data;
  const o2 = (await db.from("orders").insert({ order_number: `${TAG}-OD2`, customer_id: custA.id, order_date: "2026-12-21", status: "pending" }).select("id").single()).data;
  const dupRow = (orderId) => ({ invoice_number: dupNo, order_id: orderId, issue_date: "2026-12-21", subtotal_usd: 0, shipping_usd: 0, total_usd: 0, amount_paid_usd: 0, balance_due_usd: 0, status: "unpaid" });
  const d1 = await db.from("invoices").insert(dupRow(o1.id)).select("id").single();
  const d2 = await db.from("invoices").insert(dupRow(o2.id)).select("id").single();
  if (d1.data) await db.from("invoices").delete().eq("id", d1.data.id);
  if (d2.data) await db.from("invoices").delete().eq("id", d2.data.id);
  await db.from("orders").delete().in("id", [o1.id, o2.id]);
  if (d2.error) info("22 database ALSO enforces unique invoice numbers (duplicate insert refused)");
  else info("22 FINDING: the database does NOT enforce unique invoice_number (a duplicate insert was accepted). Numbers are unique by design only (sequence). Optional hardening: docs/sql/003_invoice_number_unique.sql (needs your approval).");

  // ---------- database failure ----------
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const cookieB = await login();
  for (const p of ["/api/invoices", `/api/invoices/${A.inv.id}`, `/api/invoices/${A.inv.id}/pdf`]) {
    const rr = await fetch(BASE + p, { headers: { cookie: cookieB } }); const tt = await rr.text();
    check(`database failure on ${p.replace(A.inv.id, "[id]")} returns a safe 503`, rr.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT|%PDF/i.test(tt), tt.slice(0, 80));
  }
} catch (e) {
  console.log("FAIL  unexpected error:", e.stack?.split("\n").slice(0, 3).join(" | ")); failed++;
} finally {
  if (priceRestore) await db.from("hair_prices").update({ price_usd: priceRestore.price_usd, updated_at: priceRestore.updated_at }).eq("id", priceRestore.id);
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
console.log(failed ? `\n${failed} check(s) failed` : "\nAll invoice checks passed");
process.exit(failed ? 1 : 0);
