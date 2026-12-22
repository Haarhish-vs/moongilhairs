import { isCancelled } from "./statuses.js";
import { inRange } from "./dates.js";

// All money is summed in integer cents to avoid floating-point drift.
const cents = (v) => Math.round(Number(v ?? 0) * 100);
const dollars = (c) => c / 100;

/**
 * Source of truth: the invoices table (cancelled invoices excluded everywhere).
 *   Total Invoiced      = Σ invoices.total_usd
 *   Total Received      = Σ invoices.amount_paid_usd           (all time)
 *                         Σ payments.amount_usd by payment_date (current month)
 *   Outstanding Balance = Σ invoices.balance_due_usd
 * Month figures use issue_date for invoiced/outstanding and payment_date for received.
 * `reconciled` is false if Σ payments (non-cancelled invoices) differs from Σ amount_paid_usd.
 */
export function summarizeFinance(invoices, payments, monthRange) {
  const active = invoices.filter((i) => !isCancelled(i.status));
  const activePayments = payments.filter((p) => !isCancelled(p.invoice_status));

  const sum = (rows, field) => rows.reduce((t, r) => t + cents(r[field]), 0);
  const monthInvoices = active.filter((i) => inRange(i.issue_date, monthRange));
  const monthPayments = activePayments.filter((p) => inRange(p.payment_date, monthRange));

  const allReceived = sum(active, "amount_paid_usd");
  return {
    allTime: {
      invoiced: dollars(sum(active, "total_usd")),
      received: dollars(allReceived),
      outstanding: dollars(sum(active, "balance_due_usd")),
    },
    thisMonth: {
      invoiced: dollars(sum(monthInvoices, "total_usd")),
      received: dollars(sum(monthPayments, "amount_usd")),
      outstanding: dollars(sum(monthInvoices, "balance_due_usd")),
    },
    reconciled: sum(activePayments, "amount_usd") === allReceived,
  };
}

/** Recent-order invoice total: sum of non-cancelled invoices, or null when none. */
export function orderInvoiceTotal(invoices) {
  // PostgREST returns an object (not an array) when the relationship is one-to-one.
  const list = Array.isArray(invoices) ? invoices : invoices ? [invoices] : [];
  const active = list.filter((i) => !isCancelled(i.status));
  return active.length ? dollars(active.reduce((t, i) => t + cents(i.total_usd), 0)) : null;
}
