// Feature 10 checks (reports & analytics) against the real Supabase project and a local dev server.
// Fixtures are marked "ZZ-TEST" and dated in March 2020 (a period with no real business data), so every figure is
// asserted EXACTLY via a custom date range. All fixtures are deleted at the end. Nothing real is modified, except one
// catalogue price that is temporarily changed to prove old sales do not move, then restored exactly.
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { resolveRange } from "../src/lib/reports/range.js";
import { generateReportPdf } from "../src/lib/reports/pdf.js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const info = (m) => console.log(`INFO  ${m}`);

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST-" + crypto.randomBytes(3).toString("hex").toUpperCase();
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const TZ = process.env.BUSINESS_TIMEZONE || "Asia/Kolkata";
const MARCH = "range=custom&from=2020-03-01&to=2020-03-31";
const EMPTY = "range=custom&from=2001-01-01&to=2001-01-31";

const start = (extra = {}) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], { stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extra } });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}
const TABLES = ["customers", "orders", "order_items", "invoices", "payments", "shipments"];
const countsOf = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.from(t).select("id", { count: "exact", head: true })).count])));
const r2 = (n) => Math.round(n * 100) / 100;
const pdfText = (buf) => [...buf.toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join("\n");

const before0 = await countsOf();
const custIds = [];
let server = start();
let savedPrice = null;
try {
  await ready();
  const cookie = await login();
  const api = (path, { auth = true } = {}) => fetch(BASE + path, { redirect: "manual", headers: auth ? { cookie } : {} });
  const J = async (path) => { const r = await api(path); return { status: r.status, body: await r.json().catch(() => null) }; };
  const rep = async (name, qs) => (await J(`/api/reports/${name}?${qs}`)).body?.data?.report;

  const ENDPOINTS = ["summary", "sales", "payments", "outstanding", "orders", "products", "shipments"];

  // ---- security & validation ----
  for (const e of ENDPOINTS) check(`unauthenticated GET /api/reports/${e} -> 401`, (await api(`/api/reports/${e}?range=month`, { auth: false })).status === 401);
  check("unauthenticated export -> 401", (await api("/api/reports/export?report=sales&format=csv&range=month", { auth: false })).status === 401);
  check("report pages redirect to login without a session", (await api("/reports/sales", { auth: false })).status >= 300);
  const bad = async (qs, what) => check(`rejected: ${what}`, (await J(`/api/reports/sales?${qs}`)).status === 400);
  await bad("range=forever", "unknown range");
  await bad("range=custom", "custom range without dates");
  await bad("range=custom&from=2026-03-05&to=2026-03-01", "start after end");
  await bad("range=custom&from=2026-02-30&to=2026-03-01", "impossible calendar date");
  await bad("range=month&from=2026-01-01&to=2026-01-31", "from/to without range=custom");
  await bad("page=0", "page 0");
  await bad("pageSize=1000", "page size 1000");
  await bad("status=pending", "status filter on a report that has none");
  check("rejected: unknown order status", (await J("/api/reports/orders?status=shipped")).status === 400);
  check("rejected: export with bad format", (await api("/api/reports/export?report=sales&format=xls&range=month")).status === 400);
  check("rejected: export with unknown report", (await api("/api/reports/export?report=secrets&format=csv&range=month")).status === 400);

  // ---- date presets match the pure range logic ----
  for (const k of ["today", "yesterday", "week", "last_week", "month", "last_month", "year", "all"]) {
    const exp = resolveRange({ range: k }, new Date(), TZ);
    const got = (await J(`/api/reports/summary?range=${k}`)).body?.data?.range;
    check(`preset "${k}" resolves to ${exp.from ?? "all time"}${exp.to ? " .. " + exp.to : ""}`, got && got.from === exp.from && got.to === exp.to);
  }

  // ---- baseline (real data) ----
  const baseOut = (await rep("outstanding", "range=month")).summary;
  const baseSum = (await J("/api/reports/summary?range=all")).body.data.cards;
  info(`baseline: outstanding $${baseOut.outstanding}, orders ${baseSum.totalOrders.value}`);

  // ---- fixtures ----
  const mkCust = async (name) => { const { data } = await db.from("customers").insert({ name: `${TAG} ${name}`, phone: "5550100", email: `${name.toLowerCase()}@example.com`, address: "1 Secret Street" }).select().single(); custIds.push(data.id); return data; };
  const A = await mkCust("Alice"), B = await mkCust("Bob");
  const prices = (await db.from("hair_prices").select("id, category_id, subtype, length_label, unit, price_usd, updated_at, hair_categories(name, slug)").eq("is_active", true)).data;
  const bundle = prices.find((p) => p.hair_categories.slug === "raw-double-drawn-hair" && p.subtype === "Curly (Wavy & Curly)" && p.length_label === "16" && p.unit === "bundle"); // $90
  const kg = prices.find((p) => p.hair_categories.slug === "raw-double-drawn-hair" && p.subtype === "Straight" && p.length_label === "20" && p.unit === "kg"); // $1,050
  const orderIds = {};
  async function mk({ n, cust, odate, ostatus, item, qty, shipping, istatus, paid = 0, due, payments = [] }) {
    const { data: o, error: oe } = await db.from("orders").insert({ order_number: `${TAG}-O${n}`, customer_id: cust.id, order_date: odate, status: ostatus }).select().single();
    if (oe) throw new Error("fixture order: " + oe.message);
    orderIds[n] = o.id;
    const line = Math.round(qty * Number(item.price_usd) * 100) / 100;
    await db.from("order_items").insert({ order_id: o.id, category_id: item.category_id, hair_price_id: item.id, item_description: `${item.hair_categories.name} - ${item.unit === "kg" ? "Straight" : "Wavy"} - ${item.length_label}"`, subtype: item.subtype, length_label: item.length_label, unit: item.unit, quantity: qty, unit_price_usd: Number(item.price_usd), line_total_usd: line });
    const total = line + shipping;
    const { data: inv, error: ie } = await db.from("invoices").insert({ invoice_number: `${TAG}-INV${n}`, order_id: o.id, issue_date: odate, due_date: due, currency: "USD", subtotal_usd: line, shipping_usd: shipping, total_usd: total, amount_paid_usd: paid, balance_due_usd: total - paid, status: istatus }).select().single();
    if (ie) throw new Error("fixture invoice: " + ie.message);
    for (const p of payments) { const { error } = await db.from("payments").insert({ invoice_id: inv.id, amount_usd: p.amount, payment_date: p.date, payment_method: p.method ?? null }); if (error) throw new Error("fixture payment: " + error.message); }
    return { o, inv };
  }
  await mk({ n: 1, cust: A, odate: "2020-03-02", ostatus: "pending", item: bundle, qty: 3, shipping: 30, istatus: "partially_paid", paid: 150, due: "2020-03-09", payments: [{ amount: 100, date: "2020-03-02", method: "Cash" }, { amount: 50, date: "2020-03-20", method: "Bank Transfer" }] });
  await mk({ n: 2, cust: A, odate: "2020-03-10", ostatus: "completed", item: kg, qty: 1.5, shipping: 0, istatus: "paid", paid: 1575, due: "2020-03-17", payments: [{ amount: 1575, date: "2020-03-11", method: "UPI" }] });
  await mk({ n: 3, cust: B, odate: "2020-03-15", ostatus: "confirmed", item: bundle, qty: 2, shipping: 20, istatus: "unpaid", due: "2020-03-22" });
  await mk({ n: 4, cust: B, odate: "2020-03-16", ostatus: "pending", item: bundle, qty: 1, shipping: 10, istatus: "cancelled", paid: 40, due: "2020-03-23", payments: [{ amount: 40, date: "2020-03-17", method: "Cash" }] });
  await mk({ n: 5, cust: B, odate: "2020-03-18", ostatus: "cancelled", item: bundle, qty: 1, shipping: 0, istatus: "unpaid", due: "2020-03-25" });
  await mk({ n: 6, cust: A, odate: "2020-02-28", ostatus: "pending", item: bundle, qty: 1, shipping: 0, istatus: "unpaid", due: "2020-03-06" });
  const sh = (n, status, ship, exp, act, courier, order) => ({ shipment_number: `${TAG}-S${n}`, order_id: orderIds[order], courier_name: courier, tracking_number: `${TAG}-T${n}`, shipping_date: ship, expected_delivery_date: exp, actual_delivery_date: act, status, delivery_address: "x" });
  const { error: se } = await db.from("shipments").insert([sh(1, "delivered", "2020-03-02", "2020-03-09", "2020-03-08", "DHL-ZZ", 1), sh(2, "in_transit", "2020-03-15", "2020-03-20", null, "FedEx-ZZ", 2), sh(3, "delayed", "2020-03-15", "2020-03-30", null, "FedEx-ZZ", 3), sh(4, "returned", "2020-03-16", "2020-03-23", null, "DHL-ZZ", 4)]);
  if (se) throw new Error("fixture shipments: " + se.message);

  // ---- summary cards ----
  const sm = (await J(`/api/reports/summary?${MARCH}`)).body.data.cards;
  check("summary: Total Orders = 5 (all statuses, by order date)", sm.totalOrders.value === 5, JSON.stringify(sm.totalOrders));
  check("summary: Total Sales = $2,075 (cancelled invoice and cancelled order excluded)", sm.totalSales.value === 2075, String(sm.totalSales.value));
  check("summary: Payments Received = $1,725 (payment on the cancelled invoice excluded)", sm.paymentsReceived.value === 1725, String(sm.paymentsReceived.value));
  check("summary: Total Shipments 4, Delivered 1", sm.totalShipments.value === 4 && sm.deliveredShipments.value === 1);
  const afterOut = (await rep("outstanding", "range=month")).summary;
  check("summary: Outstanding = all open invoices today (+$530 from my fixtures)", r2(afterOut.outstanding - baseOut.outstanding) === 530 && r2((await J("/api/reports/summary?range=month")).body.data.cards.outstanding.value - baseOut.outstanding) === 530);

  // ---- sales ----
  const s = await rep("sales", MARCH);
  check("sales: 3 orders, $2,075 invoiced, $50 shipping, average $691.67", s.summary.orders === 3 && s.summary.sales === 2075 && s.summary.shipping === 50 && s.summary.averageOrderValue === 691.67, JSON.stringify(s.summary));
  check("sales: 2 cancelled records excluded and reported", s.summary.excludedCancelled === 2);
  const dbSales = (await db.from("invoices").select("total_usd, status, orders(status)").gte("issue_date", "2020-03-01").lte("issue_date", "2020-03-31").like("invoice_number", `${TAG}%`)).data.filter((i) => i.status !== "cancelled" && i.orders?.status !== "cancelled").reduce((a, i) => a + Number(i.total_usd), 0);
  check("sales: matches an independent database sum", r2(dbSales) === s.summary.sales);
  check("sales: by category = Raw Double Drawn Hair $2,025 (item lines only)", s.byCategory.length === 1 && s.byCategory[0].value === 2025, JSON.stringify(s.byCategory));
  check("sales: by customer Alice $1,875, Bob $200", s.byCustomer.find((c) => c.name.endsWith("Alice"))?.total === 1875 && s.byCustomer.find((c) => c.name.endsWith("Bob"))?.total === 200);
  check("sales: top lengths and styles carry their own units", s.topLengths.some((l) => l.unit === "kg" && l.quantityText === "1.5 kg") && s.topSubtypes.some((x) => x.subtype === "Wavy" && x.quantityText === "5 bundles"), JSON.stringify(s.topSubtypes.map((x) => x.quantityText)));
  check("sales: daily series has a point for every day in the range, 3 sales days", s.byDate.points.length === 31 && s.byDate.points.filter((p) => p.amount > 0).length === 3);
  check("sales: monthly series is a single 2020-03 bucket of $2,075", s.byMonth.points.length === 1 && s.byMonth.points[0].amount === 2075);
  check("sales: records are linked rows (invoice + order ids)", s.list.rows.every((r) => r.invoiceId && r.orderId));
  check("sales: one-day filter 2020-03-02 -> only INV1 ($300)", (await rep("sales", "range=custom&from=2020-03-02&to=2020-03-02")).summary.sales === 300);
  check("sales: a day before the range (2020-02-28) holds only INV6 ($90) and is excluded from March", (await rep("sales", "range=custom&from=2020-02-28&to=2020-02-28")).summary.sales === 90);
  check("sales: search by customer", (await rep("sales", `${MARCH}&q=bob`)).list.total === 1);
  const pg = await rep("sales", `${MARCH}&pageSize=2&page=2&sort=total_desc`);
  check("sales: pagination and sort (page 2 of 2 holds the smallest invoice)", pg.list.totalPages === 2 && pg.list.rows.length === 1 && pg.list.rows[0].total === 200);

  // ---- payments ----
  const p = await rep("payments", MARCH);
  const dbPay = (await db.from("payments").select("amount_usd, payment_date, invoices(status, invoice_number)").gte("payment_date", "2020-03-01").lte("payment_date", "2020-03-31")).data.filter((x) => x.invoices?.invoice_number?.startsWith(TAG) && x.invoices.status !== "cancelled").reduce((a, x) => a + Number(x.amount_usd), 0);
  check("payments: total $1,725 from payment records (3 payments), cancelled-invoice payment excluded", p.summary.total === 1725 && p.summary.count === 3 && p.summary.excludedCancelled.count === 1 && p.summary.excludedCancelled.amount === 40, JSON.stringify(p.summary));
  check("payments: matches an independent database sum", r2(dbPay) === p.summary.total);
  check("payments: not derived from invoice totals (invoices total $2,075, payments $1,725)", p.summary.total !== s.summary.sales);
  check("payments: by method Cash 100, Bank Transfer 50, UPI 1575", ["Cash:100", "Bank Transfer:50", "UPI:1575"].every((x) => p.byMethod.some((m) => `${m.name}:${m.amount}` === x)));
  check("payments: by customer, by invoice and partial invoices (INV1 still owes $150)", p.byCustomer[0].amount === 1725 && p.partial.length === 1 && p.partial[0].balance === 150);
  check("payments: today/month cards come from the real current month", typeof p.summary.today.amount === "number" && typeof p.summary.month.amount === "number" && p.summary.today.date === (await J("/api/reports/payments?range=today")).body.data.range.today);
  const one = await rep("payments", "range=custom&from=2020-03-02&to=2020-03-02");
  check("payments: one-day filter counts only that payment date ($100)", one.summary.total === 100 && one.summary.count === 1);
  check("payments: method filter", (await rep("payments", `${MARCH}&method=UPI`)).list.total === 1);
  check("payments: rows link to payment, invoice and customer", p.list.rows.every((r) => r.id && r.invoiceId && r.customerId));

  // ---- outstanding ----
  const o = await rep("outstanding", `range=month&q=${TAG}`);
  check("outstanding: $530 owed, all of it overdue; cancelled invoice excluded", o.summary.outstanding === 530 && o.summary.overdue === 530 && o.summary.counts.overdue === 4, JSON.stringify(o.summary));
  check("outstanding: INV4 (cancelled) is not listed", !o.list.rows.some((r) => r.invoiceNumber.endsWith("INV4")));
  check("outstanding: filter Overdue -> 4, Unpaid -> 3, Partially paid -> 1, Paid -> 1", (await Promise.all(["overdue", "unpaid", "partially_paid", "paid"].map(async (st) => (await rep("outstanding", `range=month&q=${TAG}&status=${st}`)).list.total))).join() === "4,3,1,1");
  check("outstanding: overdue is computed, rows keep their real status (partially_paid, unpaid ...)", o.list.rows.every((r) => ["unpaid", "partially_paid", "paid"].includes(r.status)) && o.list.rows.some((r) => r.overdue && r.daysOverdue > 0));
  check("outstanding: search by customer name", (await rep("outstanding", `range=month&q=${encodeURIComponent(TAG + " Bob")}`)).list.total === 2);

  // ---- orders ----
  const od = await rep("orders", MARCH);
  check("orders: 5 orders; pending 2, confirmed 1, processing 0, completed 1, cancelled 1", od.summary.total === 5 && od.summary.byStatus.map((x) => x.count).join() === "2,1,0,1,1", JSON.stringify(od.summary.byStatus));
  check("orders: average order value $691.67 (invoiced, non-cancelled orders only)", od.summary.averageOrderValue === 691.67);
  check("orders: status filter + order-number search + links", (await rep("orders", `${MARCH}&status=completed`)).list.total === 1 && (await rep("orders", `${MARCH}&q=${TAG}-O3`)).list.total === 1 && od.list.rows.every((r) => r.id));
  check("orders: by customer counts", od.byCustomer.find((c) => c.name.endsWith("Bob"))?.orders === 3);

  // ---- products ----
  const pr = await rep("products", MARCH);
  check("products: $2,115 from saved item prices; cancelled order's line excluded", pr.summary.value === 2115 && pr.summary.excludedCancelledLines === 1 && pr.summary.lines === 4, JSON.stringify(pr.summary));
  check("products: bundles and kg are kept apart (6 bundles / 1.5 kg)", pr.byCategory.find((x) => x.unit === "bundle")?.quantityText === "6 bundles" && pr.byCategory.find((x) => x.unit === "kg")?.quantityText === "1.5 kg");
  check("products: by style, by length, most frequent", pr.bySubtype.length === 2 && pr.byLength.length === 2 && pr.frequent[0].orders >= 1);
  savedPrice = { id: bundle.id, price: bundle.price_usd, updated_at: bundle.updated_at };
  await db.from("hair_prices").update({ price_usd: 999 }).eq("id", bundle.id);
  const prAfter = await rep("products", MARCH);
  const saAfter = await rep("sales", MARCH);
  check("historical prices: raising the catalogue price to $999 changes no old product or sales figure", prAfter.summary.value === 2115 && saAfter.summary.sales === 2075);
  await db.from("hair_prices").update({ price_usd: savedPrice.price, updated_at: savedPrice.updated_at }).eq("id", bundle.id);
  savedPrice = null;
  const restored = (await db.from("hair_prices").select("price_usd, updated_at").eq("id", bundle.id).single()).data;
  check("catalogue price restored exactly", Number(restored.price_usd) === Number(bundle.price_usd) && restored.updated_at === bundle.updated_at);

  // ---- shipments ----
  const sp = await rep("shipments", MARCH);
  check("shipments: total 4, delivered 1, in transit 1, returned 1", sp.summary.total === 4 && sp.summary.delivered === 1 && sp.summary.inTransit === 1 && sp.summary.returned === 1, JSON.stringify(sp.summary));
  check("shipments: delayed 2 (status delayed + in-transit past its expected date)", sp.summary.delayed === 2);
  check("shipments: courier table (DHL-ZZ 2, FedEx-ZZ 2) and 1 of 1 delivered on time", sp.byCourier.find((c) => c.name === "DHL-ZZ")?.total === 2 && sp.byCourier.find((c) => c.name === "FedEx-ZZ")?.total === 2 && sp.summary.onTimeDeliveries === 1 && sp.summary.deliveredCount === 1);
  check("shipments: status distribution lists all 8 statuses", sp.statusDistribution.length === 8);
  check("shipments: status filter and tracking search", (await rep("shipments", `${MARCH}&status=delayed`)).list.total === 1 && (await rep("shipments", `${MARCH}&q=${TAG}-T2`)).list.total === 1);

  // ---- empty period ----
  const e = { sales: await rep("sales", EMPTY), payments: await rep("payments", EMPTY), orders: await rep("orders", EMPTY), products: await rep("products", EMPTY), shipments: await rep("shipments", EMPTY) };
  check("empty period: every report returns zeros and empty lists, no errors", e.sales.summary.sales === 0 && e.sales.list.total === 0 && e.payments.summary.total === 0 && e.orders.summary.total === 0 && e.products.summary.value === 0 && e.shipments.summary.total === 0 && e.sales.byCategory.length === 0);
  const sumE = (await J(`/api/reports/summary?${EMPTY}`)).body.data.cards;
  check("empty period: summary cards are 0", sumE.totalOrders.value === 0 && sumE.totalSales.value === 0 && sumE.paymentsReceived.value === 0 && sumE.totalShipments.value === 0);

  // ---- exports ----
  const csvRes = await api(`/api/reports/export?report=sales&format=csv&${MARCH}`);
  const csvBytes = Buffer.from(await csvRes.arrayBuffer());
  const csv = csvBytes.toString("utf8"); // note: fetch().text() would silently drop the BOM, so it is checked on the raw bytes
  check("CSV export: 200, text/csv, filename, UTF-8 BOM", csvRes.status === 200 && /text\/csv/.test(csvRes.headers.get("content-type")) && /MOONGILHAIRS-sales-report-2020-03-01_to_2020-03-31\.csv/.test(csvRes.headers.get("content-disposition")) && csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf);
  const lines = csv.split("\r\n");
  const hdr = lines.findIndex((l) => l.startsWith("Invoice,Order"));
  check("CSV export: title, period, basis, 3 invoice rows and a TOTAL row of 2075.00", lines[1].replace(/^\ufeff/, "") === "Sales Report" || lines[1] === "Sales Report" && lines[2].startsWith("Period,") && hdr > 0 && lines.slice(hdr + 1).filter((l) => l.includes(TAG)).length === 3 && lines.some((l) => /^TOTAL,.*2075\.00$/.test(l)), lines.slice(hdr, hdr + 2).join(" | "));
  check("CSV export: money columns say (USD) and hold plain numbers", /Total \(USD\)/.test(lines[hdr]) && !/\$/.test(lines.slice(hdr + 1).join("")));
  check("exports contain no email, phone or address", !/example\.com|5550100|Secret Street/.test(csv));
  const ov = await (await api(`/api/reports/export?report=outstanding&format=csv&range=month&q=${TAG}&status=overdue`)).text();
  check("CSV export respects filters (outstanding, overdue only -> 4 rows, $530)", ov.split("\r\n").filter((l) => l.includes(TAG + "-INV")).length === 4 && /TOTAL,.*530\.00/.test(ov));
  for (const rpt of ["sales", "payments", "outstanding", "orders", "products", "shipments"]) {
    const r = await api(`/api/reports/export?report=${rpt}&format=pdf&${rpt === "outstanding" ? "range=month" : MARCH}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const t = pdfText(buf);
    check(`PDF export (${rpt}): valid PDF, title, period, USD only`, r.status === 200 && buf.subarray(0, 5).toString() === "%PDF-" && /MOONGILHAIRS/.test(t) && /Period:/.test(t) && !/GBP|£|EUR/.test(t) && /\.pdf"/.test(r.headers.get("content-disposition")));
  }
  const emptyCsv = await (await api(`/api/reports/export?report=sales&format=csv&${EMPTY}`)).text();
  check("CSV export of an empty period: headings and a zero TOTAL, no rows", /TOTAL,.*0\.00/.test(emptyCsv) && !emptyCsv.includes("INV"));
  const big = { title: "Big", basis: "b", rangeText: "r", summary: [], columns: [{ key: "a", label: "Name" }, { key: "v", label: "Value", type: "usd" }], rows: Array.from({ length: 150 }, (_, i) => ({ a: `Row ${i + 1}`, v: i + 0.5 })), totals: { v: 100 } };
  const bigPdf = generateReportPdf(big);
  const bigText = pdfText(bigPdf);
  check("multi-page PDF: 150 rows run past one page and the table header repeats", (bigPdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length >= 3 && (bigText.match(/Value/g) || []).length >= 3);

  // ---- leaks ----
  const blob = JSON.stringify([s, p, o, od, pr, sp]);
  check("responses never contain keys, hashes or the service secret", !/sb_secret|sb_publishable|\$2[aby]\$|SUPABASE_SECRET/.test(blob));

  // ---- database failure ----
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const c2 = await login();
  const fail = async (path) => { const r = await fetch(BASE + path, { headers: { cookie: c2 } }); const b = await r.json().catch(() => null); return r.status === 503 && b?.error?.code === "DATABASE_ERROR" && !/sb_secret|invalid_for_failure/.test(JSON.stringify(b)); };
  for (const e2 of ENDPOINTS) check(`database failure on /api/reports/${e2} -> safe 503`, await fail(`/api/reports/${e2}?range=month`));
  check("database failure on export -> safe 503", await fail("/api/reports/export?report=sales&format=csv&range=month"));
} finally {
  if (savedPrice) await db.from("hair_prices").update({ price_usd: savedPrice.price, updated_at: savedPrice.updated_at }).eq("id", savedPrice.id);
  const os = custIds.length ? (await db.from("orders").select("id").in("customer_id", custIds)).data ?? [] : [];
  const ids = os.map((x) => x.id);
  if (ids.length) {
    await db.from("shipments").delete().in("order_id", ids);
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
console.log(failed ? `\n${failed} check(s) failed` : "\nAll report checks passed");
process.exit(failed ? 1 : 0);
