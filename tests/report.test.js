import test from "node:test";
import assert from "node:assert/strict";
import { resolveRange, addDays, eachDay } from "../src/lib/reports/range.js";
import { reportQuerySchema, checkStatus } from "../src/lib/reports/schema.js";
import { csvCell, reportToCsv } from "../src/lib/reports/csv.js";
import { salesReport, paymentsReport, outstandingReport, ordersReport, productsReport, shipmentsReport, qtyText } from "../src/lib/reports/aggregate.js";
import { buildExportTable, exportFilename } from "../src/lib/reports/export.js";
import { generateReportPdf } from "../src/lib/reports/pdf.js";

// Wednesday 2026-12-23 12:00 India time
const NOW = new Date("2026-12-23T06:30:00Z");
const R = (range, extra = {}) => resolveRange({ range, ...extra }, NOW, "Asia/Kolkata");

test("every date preset resolves to the right inclusive calendar days", () => {
  assert.deepEqual([R("today").from, R("today").to], ["2026-12-23", "2026-12-23"]);
  assert.deepEqual([R("yesterday").from, R("yesterday").to], ["2026-12-22", "2026-12-22"]);
  assert.deepEqual([R("week").from, R("week").to], ["2026-12-21", "2026-12-27"]); // Monday-Sunday
  assert.deepEqual([R("last_week").from, R("last_week").to], ["2026-12-14", "2026-12-20"]);
  assert.deepEqual([R("month").from, R("month").to], ["2026-12-01", "2026-12-31"]);
  assert.deepEqual([R("last_month").from, R("last_month").to], ["2026-11-01", "2026-11-30"]);
  assert.deepEqual([R("year").from, R("year").to], ["2026-01-01", "2026-12-31"]);
  assert.deepEqual([R("all").from, R("all").to], [null, null]);
  assert.deepEqual([R("custom", { from: "2026-02-01", to: "2026-02-28" }).from, R("custom", { from: "2026-02-01", to: "2026-02-28" }).to], ["2026-02-01", "2026-02-28"]);
});

test("timezone boundary: 23:30 UTC on the 22nd is already the 23rd in India", () => {
  const r = resolveRange({ range: "today" }, new Date("2026-12-22T20:00:00Z"), "Asia/Kolkata");
  assert.equal(r.today, "2026-12-23");
  assert.equal(resolveRange({ range: "today" }, new Date("2026-12-22T20:00:00Z"), "UTC").today, "2026-12-22");
});

test("January: last month is last December, last week crosses the year", () => {
  const jan = (range) => resolveRange({ range }, new Date("2027-01-02T06:00:00Z"), "Asia/Kolkata");
  assert.deepEqual([jan("last_month").from, jan("last_month").to], ["2026-12-01", "2026-12-31"]);
  assert.deepEqual([jan("last_week").from, jan("last_week").to], ["2026-12-21", "2026-12-27"]);
});

test("leap-year February and invalid custom ranges", () => {
  assert.equal(resolveRange({ range: "month" }, new Date("2028-02-10T06:00:00Z"), "Asia/Kolkata").to, "2028-02-29");
  assert.throws(() => R("custom", { from: "2026-03-05", to: "2026-03-01" }));
  assert.throws(() => R("custom", { from: "2026-02-30", to: "2026-03-01" }));
  assert.throws(() => R("custom"));
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(eachDay("2026-12-30", "2027-01-02").length, 4);
});

test("query validation: custom needs both dates, from/to rejected otherwise, bad values rejected", () => {
  assert.equal(reportQuerySchema.safeParse({ range: "custom", from: "2026-01-01" }).success, false);
  assert.equal(reportQuerySchema.safeParse({ range: "month", from: "2026-01-01", to: "2026-01-31" }).success, false);
  assert.equal(reportQuerySchema.safeParse({ range: "custom", from: "2026-02-01", to: "2026-01-01" }).success, false);
  assert.equal(reportQuerySchema.safeParse({ range: "forever" }).success, false);
  assert.equal(reportQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(reportQuerySchema.safeParse({ pageSize: "500" }).success, false);
  assert.equal(reportQuerySchema.safeParse({ range: "year" }).success, true);
  assert.equal(checkStatus("orders", "shipped") !== null, true);
  assert.equal(checkStatus("orders", "pending"), null);
  assert.equal(checkStatus("sales", "pending") !== null, true);
  assert.equal(checkStatus("outstanding", "overdue"), null);
});

test("CSV: quoting, spreadsheet-formula protection, USD numbers, totals row", () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("-5"), "'-5");
  assert.equal(csvCell(null), "");
  const csv = reportToCsv({ title: "T", rangeText: "x", basis: "b", summary: [["S", "1"]], columns: [{ key: "n", label: "Name" }, { key: "v", label: "Value", type: "usd" }], rows: [{ n: "A", v: 1234.5 }], totals: { v: 1234.5 } });
  assert.match(csv, /Value \(USD\)/);
  assert.match(csv, /A,1234\.50/);
  assert.match(csv, /TOTAL,1234\.50/);
  assert.ok(!csv.includes("$"));
});

const item = (category, subtype, length, unit, quantity, lineTotal) => ({ category, subtype, length, unit, quantity, lineTotal });
const sale = (n, status, orderStatus, total, items, customer = "Ann", date = "2026-12-10") => ({
  invoiceId: `i${n}`, invoiceNumber: `INV${n}`, invoiceStatus: status, orderId: `o${n}`, orderNumber: `ORD${n}`, orderStatus, issueDate: date,
  customerId: customer, customerName: customer, subtotal: total - 10, shipping: 10, total, items,
});

test("sales: cancelled invoices and cancelled orders never count; average and shipping are exact", () => {
  const rows = [
    sale(1, "paid", "completed", 110, [item("Single", "Straight", "16", "100g_piece", 2, 100)]),
    sale(2, "unpaid", "pending", 210.5, [item("Single", "Straight", "18", "100g_piece", 1, 200.5)], "Bob"),
    sale(3, "cancelled", "pending", 999, [item("Single", "Straight", "20", "100g_piece", 1, 989)]),
    sale(4, "unpaid", "cancelled", 888, [item("Closure", "HD", "12", "piece", 1, 878)]),
  ];
  const r = salesReport(rows, R("month"), {});
  assert.equal(r.summary.orders, 2);
  assert.equal(r.summary.sales, 320.5);
  assert.equal(r.summary.shipping, 20);
  assert.equal(r.summary.averageOrderValue, 160.25);
  assert.equal(r.summary.excludedCancelled, 2);
  assert.equal(r.byCategory.length, 1);
  assert.equal(r.byCategory[0].value, 300.5);
  assert.equal(r.byCustomer[0].name, "Bob");
  assert.equal(r.list.total, 2);
  assert.equal(r.byDate.points.find((p) => p.key === "2026-12-10").amount, 320.5);
});

test("sales: search, sort and pagination; no float drift (0.1 + 0.2)", () => {
  const rows = [sale(1, "paid", "completed", 10.1, []), sale(2, "paid", "completed", 10.2, [], "Bob")];
  const r = salesReport(rows, R("month"), { q: "bob" });
  assert.equal(r.list.total, 1);
  assert.equal(salesReport(rows, R("month"), {}).summary.sales, 20.3);
  const sorted = salesReport(rows, R("month"), { sort: "total_asc", pageSize: 1, page: 2 });
  assert.equal(sorted.list.rows[0].invoiceNumber, "INV2");
  assert.equal(sorted.list.totalPages, 2);
});

const pay = (id, amount, date, method, status, inv = "i1") => ({ id, amount, date, method, invoiceId: inv, invoiceNumber: "INV" + inv, invoiceStatus: status, invoiceTotal: 100, invoicePaid: amount, invoiceBalance: 100 - amount, customerId: "c", customerName: "Ann", transactionReference: null });

test("payments: based on payment records, cancelled invoices excluded, methods grouped, today and month cards", () => {
  const month = [pay("aaaaaaaa-1", 40, "2026-12-23", "Cash", "partially_paid"), pay("bbbbbbbb-2", 25.5, "2026-12-05", null, "partially_paid"), pay("cccccccc-3", 70, "2026-12-06", "UPI", "cancelled", "i2")];
  const r = paymentsReport(month, { range: R("month"), today: "2026-12-23", monthPayments: month, openInvoices: [{ id: "i1", invoiceNumber: "INV1", balance: 34.5, customerName: "Ann" }] }, {});
  assert.equal(r.summary.total, 65.5);
  assert.equal(r.summary.today.amount, 40);
  assert.equal(r.summary.month.amount, 65.5);
  assert.equal(r.summary.excludedCancelled.count, 1);
  assert.deepEqual(r.byMethod.map((m) => m.name).sort(), ["Cash", "Not specified"]);
  assert.equal(r.partial.length, 1);
  assert.equal(r.outstandingBalances.total, 34.5);
  assert.match(r.list.rows[0].reference, /^PAY-[0-9A-Z]{8}$/);
  const cash = paymentsReport(month, { range: R("month"), today: "2026-12-23", monthPayments: month }, { method: "Cash" });
  assert.equal(cash.list.total, 1);
});

const inv = (n, status, total, paid, due, customer = "Ann") => ({ id: `i${n}`, invoiceNumber: `INV${n}`, status, issueDate: "2026-12-01", dueDate: due, total, paid, balance: +(total - paid).toFixed(2), customerId: customer, customerName: customer });

test("outstanding: cancelled excluded from totals; overdue is computed from the due date, never a stored status", () => {
  const rows = [inv(1, "unpaid", 100, 0, "2026-12-08"), inv(2, "partially_paid", 100, 40, "2026-12-30"), inv(3, "paid", 100, 100, "2026-12-01"), inv(4, "cancelled", 500, 0, "2026-11-01"), inv(5, "partially_paid", 50, 10, "2026-12-23")];
  const r = outstandingReport(rows, "2026-12-23", {});
  assert.equal(r.summary.outstanding, 100 + 60 + 40);
  assert.equal(r.summary.overdue, 100); // INV5 is due today, not overdue; paid invoices never overdue
  assert.equal(r.summary.counts.overdue, 1);
  assert.equal(r.list.total, 4);
  const over = outstandingReport(rows, "2026-12-23", { status: "overdue" });
  assert.deepEqual(over.list.rows.map((x) => x.invoiceNumber), ["INV1"]);
  assert.equal(over.list.rows[0].daysOverdue, 15);
  assert.equal(outstandingReport(rows, "2026-12-23", { status: "paid" }).list.total, 1);
  assert.equal(outstandingReport(rows, "2026-12-23", { q: "inv2" }).summary.outstanding, 60);
});

test("orders: counts per existing status, average only over invoiced non-cancelled orders", () => {
  const o = (n, status, total, inv = "unpaid") => ({ id: `o${n}`, orderNumber: `ORD${n}`, orderDate: "2026-12-10", status, customerId: "c", customerName: "Ann", invoiceTotal: total, invoiceStatus: inv });
  const r = ordersReport([o(1, "pending", 100), o(2, "completed", 200), o(3, "cancelled", 900), o(4, "pending", null)], R("month"), {});
  assert.equal(r.summary.total, 4);
  assert.deepEqual(r.summary.byStatus.map((s) => s.count), [2, 0, 0, 1, 1]);
  assert.equal(r.summary.averageOrderValue, 150);
  assert.equal(ordersReport([o(1, "pending", 1), o(2, "completed", 2)], R("month"), { status: "completed" }).list.total, 1);
});

test("products: snapshot values used, cancelled orders excluded, units never mixed", () => {
  const it = (orderId, orderStatus, c, s, l, u, q, v) => ({ orderId, orderStatus, ...item(c, s, l, u, q, v) });
  const r = productsReport([
    it("o1", "pending", "Raw Double Drawn", "Straight", "16", "kg", 1.5, 1350),
    it("o2", "completed", "Raw Double Drawn", "Straight", "16", "bundle", 3, 225),
    it("o3", "cancelled", "Raw Double Drawn", "Straight", "16", "kg", 9, 8100),
    it("o4", "pending", "Raw Double Drawn", "Straight", "16", "kg", 0.5, 450),
  ]);
  assert.equal(r.summary.value, 2025);
  assert.equal(r.summary.excludedCancelledLines, 1);
  const kg = r.byCategory.find((x) => x.unit === "kg");
  const bundle = r.byCategory.find((x) => x.unit === "bundle");
  assert.equal(kg.quantity, 2); assert.equal(kg.quantityText, "2 kg"); assert.equal(kg.value, 1800);
  assert.equal(bundle.quantityText, "3 bundles");
  assert.equal(r.byLength.length, 2);
  assert.equal(qtyText(1, "bundle"), "1 bundle");
  assert.equal(qtyText(0.125, "kg"), "0.125 kg");
});

test("shipments: status counts, delayed = status or past expected date, courier and on-time stats", () => {
  const s = (n, status, courier, ship, exp, act) => ({ id: `s${n}`, shipmentNumber: `SHP${n}`, status, courier, trackingNumber: `T${n}`, shippingDate: ship, expectedDate: exp, actualDate: act, orderId: "o", orderNumber: "ORD1", customerName: "Ann" });
  const rows = [s(1, "delivered", "DHL", "2026-12-01", "2026-12-08", "2026-12-07"), s(2, "delivered", "DHL", "2026-12-01", "2026-12-08", "2026-12-10"), s(3, "in_transit", "FedEx", "2026-12-15", "2026-12-20", null), s(4, "delayed", "FedEx", "2026-12-15", "2026-12-30", null), s(5, "returned", "DHL", "2026-12-02", "2026-12-09", null)];
  const r = shipmentsReport(rows, R("month"), "2026-12-23", {});
  assert.equal(r.summary.total, 5);
  assert.equal(r.summary.delivered, 2);
  assert.equal(r.summary.inTransit, 1);
  assert.equal(r.summary.delayed, 2); // SHP4 by status, SHP3 past its expected date
  assert.equal(r.summary.returned, 1);
  assert.equal(r.summary.onTimeDeliveries, 1);
  assert.equal(r.byCourier.find((c) => c.name === "DHL").total, 3);
  assert.equal(r.statusDistribution.length, 8);
  assert.equal(shipmentsReport([], R("month"), "2026-12-23", {}).summary.total, 0);
});

test("export table and PDF: only listed columns, filtered rows, totals, USD only, filename", async () => {
  const d = salesReport([sale(1, "paid", "completed", 110, [item("Single", "Straight", "16", "100g_piece", 2, 100)])], R("month"), { pageSize: 1000000 });
  const t = buildExportTable("sales", d, R("month"));
  assert.equal(t.title, "Sales Report");
  assert.equal(t.rows.length, 1);
  assert.equal(t.totals.total, 110);
  assert.ok(!JSON.stringify(t.columns).match(/email|phone|address/i));
  const pdf = generateReportPdf(t);
  const text = Buffer.from(pdf).toString("latin1").replace(/\\([()\\])/g, "$1");
  assert.ok(pdf.subarray(0, 5).toString() === "%PDF-");
  assert.ok(!/GBP|£|EUR/.test(text));
  assert.match(exportFilename("sales", R("month"), "csv"), /^MOONGILHAIRS-sales-report-2026-12-01_to_2026-12-31\.csv$/);
  const empty = buildExportTable("sales", salesReport([], R("month"), { pageSize: 1000000 }), R("month"));
  assert.equal(generateReportPdf(empty).subarray(0, 5).toString(), "%PDF-");
  assert.equal(reportToCsv(empty).split("\r\n").filter((l) => l.startsWith("TOTAL")).length, 1);
});
