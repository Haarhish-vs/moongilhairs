import test from "node:test";
import assert from "node:assert/strict";
import { recordPaymentSchema, paymentListQuerySchema, invoicePickerQuerySchema, PAYMENT_METHODS } from "../src/lib/payments/schema.js";
import { parseMoneyCents } from "../src/lib/orders/money.js";
import { invoiceStatus } from "../src/lib/orders/money.js";

const ID = "01e2a682-229e-4c07-ad98-ddeab6ebc3f7";
const good = { invoice_id: ID, amount: "125.50", payment_date: "2020-01-01", payment_method: "Cash" };

test("record payment: valid input parses to integer cents", () => {
  const r = recordPaymentSchema.safeParse(good);
  assert.equal(r.success, true);
  assert.equal(r.data.amount, 12550);
  assert.equal(recordPaymentSchema.safeParse({ ...good, amount: 20 }).data.amount, 2000);
  assert.equal(recordPaymentSchema.safeParse({ ...good, amount: "0.10" }).data.amount, 10);
});

test("record payment: decimal-safe, no float drift (0.1 + 0.2 style values stay exact)", () => {
  assert.equal(parseMoneyCents("0.30"), 30);
  assert.equal(parseMoneyCents(19.99), 1999);
  assert.equal(parseMoneyCents("1000000"), null, "above the maximum");
});

test("record payment: invalid amounts are rejected", () => {
  for (const amount of ["", "0", "0.00", "-5", "abc", "1.234", "1e3", "NaN", null, undefined, "12,5", "$5", " ", 0, -1]) {
    assert.equal(recordPaymentSchema.safeParse({ ...good, amount }).success, false, JSON.stringify(amount));
  }
});

test("record payment: invalid invoice ids, dates and unknown fields are rejected", () => {
  for (const invoice_id of ["", "abc", "123", "not-a-uuid", undefined, null]) {
    assert.equal(recordPaymentSchema.safeParse({ ...good, invoice_id }).success, false, String(invoice_id));
  }
  for (const payment_date of ["", "2026-13-01", "2026-02-31", "yesterday", "01/02/2026", undefined]) {
    assert.equal(recordPaymentSchema.safeParse({ ...good, payment_date }).success, false, String(payment_date));
  }
  assert.equal(recordPaymentSchema.safeParse({ ...good, payment_date: "2999-01-01" }).success, false, "future date");
  // the client may never send totals, balances, status or paid amounts
  for (const extra of [{ total_usd: 1 }, { balance_due_usd: 0 }, { amount_paid_usd: 9 }, { status: "paid" }, { amount_usd: 5 }]) {
    assert.equal(recordPaymentSchema.safeParse({ ...good, ...extra }).success, false, JSON.stringify(extra));
  }
});

test("record payment: optional text is trimmed and length-limited", () => {
  const r = recordPaymentSchema.safeParse({ ...good, transaction_reference: "  TXN-1  ", notes: "   " });
  assert.equal(r.data.transaction_reference, "TXN-1");
  assert.equal(r.data.notes, undefined);
  assert.equal(recordPaymentSchema.safeParse({ ...good, transaction_reference: "x".repeat(151) }).success, false);
  assert.equal(recordPaymentSchema.safeParse({ ...good, notes: "x".repeat(1001) }).success, false);
  assert.equal(recordPaymentSchema.safeParse({ ...good, payment_method: "x".repeat(51) }).success, false);
});

test("payment methods are suggestions, not a database enum", () => {
  assert.deepEqual(PAYMENT_METHODS, ["Cash", "Bank Transfer", "UPI", "Other"]);
});

test("list and picker query validation", () => {
  assert.equal(paymentListQuerySchema.safeParse({}).success, true);
  assert.equal(paymentListQuerySchema.safeParse({ from: "2026-12-31", to: "2026-01-01" }).success, false);
  assert.equal(paymentListQuerySchema.safeParse({ sort: "sideways" }).success, false);
  assert.equal(paymentListQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(paymentListQuerySchema.safeParse({ pageSize: "500" }).success, false);
  assert.equal(invoicePickerQuerySchema.safeParse({ id: "nope" }).success, false);
  assert.equal(invoicePickerQuerySchema.safeParse({ q: "INV", id: ID }).success, true);
});

test("invoice status transitions follow the payments", () => {
  assert.equal(invoiceStatus(10000, 0), "unpaid");
  assert.equal(invoiceStatus(10000, 1), "partially_paid");
  assert.equal(invoiceStatus(10000, 9999), "partially_paid");
  assert.equal(invoiceStatus(10000, 10000), "paid");
});
