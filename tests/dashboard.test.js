import test from "node:test";
import assert from "node:assert/strict";
import { getRange, inRange, todayInTimezone } from "../src/lib/dashboard/dates.js";
import { summarizeFinance, orderInvoiceTotal } from "../src/lib/dashboard/finance.js";
import { isCancelled } from "../src/lib/dashboard/statuses.js";

const TZ = "Asia/Kolkata";

test("today uses the business timezone, not UTC", () => {
  // 2026-12-22 20:00 UTC is already 2026-12-23 01:30 in India
  assert.equal(todayInTimezone(new Date("2026-12-22T20:00:00Z"), TZ), "2026-12-23");
  assert.equal(todayInTimezone(new Date("2026-12-22T20:00:00Z"), "UTC"), "2026-12-22");
});

test("date ranges", () => {
  const now = new Date("2026-12-23T06:00:00Z"); // Wednesday
  assert.deepEqual(getRange("today", now, TZ), { from: "2026-12-23", to: "2026-12-23" });
  assert.deepEqual(getRange("week", now, TZ), { from: "2026-12-21", to: "2026-12-27" }); // Mon–Sun
  assert.deepEqual(getRange("month", now, TZ), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(getRange("all", now, TZ), { from: null, to: null });
  // Sunday belongs to the week that started the previous Monday
  assert.deepEqual(getRange("week", new Date("2026-12-27T06:00:00Z"), TZ), { from: "2026-12-21", to: "2026-12-27" });
  // February in a leap year / year boundary
  assert.equal(getRange("month", new Date("2028-02-10T00:00:00Z"), TZ).to, "2028-02-29");
  assert.deepEqual(getRange("week", new Date("2027-01-01T06:00:00Z"), TZ), { from: "2026-12-28", to: "2027-01-03" });
  assert.throws(() => getRange("yesterday", now, TZ));
});

test("inRange is inclusive and null-safe", () => {
  const r = { from: "2026-12-01", to: "2026-12-31" };
  assert.ok(inRange("2026-12-01", r) && inRange("2026-12-31", r));
  assert.ok(!inRange("2026-11-30", r) && !inRange("2027-01-01", r) && !inRange(null, r));
  assert.ok(inRange("1999-01-01", { from: null, to: null }));
});

test("cancelled detection", () => {
  assert.ok(isCancelled("cancelled") && isCancelled("Canceled"));
  assert.ok(!isCancelled("unpaid") && !isCancelled("partially_paid") && !isCancelled(undefined));
});

const month = { from: "2026-12-01", to: "2026-12-31" };
const invoices = [
  { status: "paid", issue_date: "2026-12-05", total_usd: 100.1, amount_paid_usd: 100.1, balance_due_usd: 0 },
  { status: "partially_paid", issue_date: "2026-12-10", total_usd: 200.2, amount_paid_usd: 50, balance_due_usd: 150.2 },
  { status: "unpaid", issue_date: "2026-11-20", total_usd: 300, amount_paid_usd: 0, balance_due_usd: 300 },
  { status: "cancelled", issue_date: "2026-12-12", total_usd: 999, amount_paid_usd: 0, balance_due_usd: 999 },
];
const payments = [
  { amount_usd: 100.1, payment_date: "2026-12-06", invoice_status: "paid" },
  { amount_usd: 50, payment_date: "2026-12-11", invoice_status: "partially_paid" },
  { amount_usd: 25, payment_date: "2026-12-13", invoice_status: "cancelled" }, // ignored
];

test("finance: all-time excludes cancelled, no float drift", () => {
  const f = summarizeFinance(invoices, payments, month);
  assert.equal(f.allTime.invoiced, 600.3);
  assert.equal(f.allTime.received, 150.1);
  assert.equal(f.allTime.outstanding, 450.2);
  assert.equal(f.reconciled, true);
});

test("finance: current month uses issue_date and payment_date", () => {
  const f = summarizeFinance(invoices, payments, month).thisMonth;
  assert.equal(f.invoiced, 300.3); // Dec invoices, cancelled excluded; Nov invoice excluded
  assert.equal(f.received, 150.1);
  assert.equal(f.outstanding, 150.2);
});

test("finance: payments are never double counted; mismatch flagged", () => {
  const f = summarizeFinance(invoices, [...payments, { amount_usd: 10, payment_date: "2026-12-14", invoice_status: "paid" }], month);
  assert.equal(f.allTime.received, 150.1); // still from invoices
  assert.equal(f.reconciled, false);
});

test("finance: empty data gives zeros", () => {
  const f = summarizeFinance([], [], month);
  assert.deepEqual(f.allTime, { invoiced: 0, received: 0, outstanding: 0 });
  assert.deepEqual(f.thisMonth, { invoiced: 0, received: 0, outstanding: 0 });
  assert.equal(f.reconciled, true);
});

test("order invoice total", () => {
  assert.equal(orderInvoiceTotal([]), null);
  assert.equal(orderInvoiceTotal(undefined), null);
  assert.equal(orderInvoiceTotal({ total_usd: 42.25, status: "unpaid" }), 42.25); // one-to-one embed returns an object
  assert.equal(orderInvoiceTotal(null), null);
  assert.equal(orderInvoiceTotal([{ total_usd: 10.1, status: "unpaid" }, { total_usd: 5, status: "cancelled" }]), 10.1);
  assert.equal(orderInvoiceTotal([{ total_usd: 5, status: "cancelled" }]), null);
});
