import "server-only";
import { ApiError } from "@/lib/api";
import { resolveRange } from "./range.js";
import { itemStyle } from "../orders/item-style.js";
import { checkStatus } from "./schema.js";
import {
  salesReport, paymentsReport, outstandingReport, ordersReport, productsReport, shipmentsReport,
  cents, usd, isCancelled, NO_METHOD_LABEL,
} from "./aggregate.js";

// Read-only. Every report fetches ONLY the rows it needs (date filter applied in the database), then aggregates
// in memory in integer cents. PostgREST returns at most 1000 rows per request, so rows are fetched in pages.

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const one = (v) => (Array.isArray(v) ? v[0] : v) ?? null;
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const num = (v) => Number(v ?? 0);
const PAGE = 1000;
const MAX_ROWS = 100000; // hard stop so one request can never run away

/** Runs `build()` (a fresh query each time) page by page until every row is read. */
async function fetchAll(build) {
  const out = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw dbError();
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const between = (q, col, { from, to }) => {
  let r = q;
  if (from) r = r.gte(col, from);
  if (to) r = r.lte(col, to);
  return r;
};

export function rangeFromQuery(query, timezone) {
  try {
    return resolveRange({ range: query.range ?? "month", from: query.from, to: query.to }, new Date(), timezone);
  } catch (e) {
    throw new ApiError(400, "VALIDATION_ERROR", e.message === "Invalid custom range" ? "Choose a valid start and end date" : "Invalid date range");
  }
}

export function assertStatus(report, status) {
  const msg = checkStatus(report, status);
  if (msg) throw new ApiError(400, "VALIDATION_ERROR", msg, { status: msg });
}

const shapeItem = (i) => ({
  category: one(i.hair_categories)?.name ?? "Unknown category",
  subtype: itemStyle(i.item_description, i.subtype), // the style the customer asked for (Straight / Wavy / Curly ...)
  length: i.length_label,
  unit: i.unit,
  quantity: num(i.quantity),
  lineTotal: num(i.line_total_usd), // historical snapshot, never the current catalogue price
});

// ---------------------------------------------------------------------------------------------------- sales
const SALES_SELECT = "id, invoice_number, status, issue_date, subtotal_usd, shipping_usd, total_usd, order_id, orders(id, order_number, status, customer_id, customers(id, name), order_items(subtype, item_description, length_label, unit, quantity, line_total_usd, hair_categories(name)))";

async function loadSales(supabase, range) {
  const rows = await fetchAll(() => between(supabase.from("invoices").select(SALES_SELECT).order("id"), "issue_date", range));
  return rows.map((r) => {
    const o = one(r.orders);
    const c = one(o?.customers);
    return {
      invoiceId: r.id, invoiceNumber: r.invoice_number, invoiceStatus: r.status, orderId: r.order_id, orderNumber: o?.order_number ?? "", orderStatus: o?.status ?? "",
      issueDate: r.issue_date, customerId: c?.id ?? null, customerName: c?.name ?? null,
      subtotal: num(r.subtotal_usd), shipping: num(r.shipping_usd), total: num(r.total_usd), items: arr(o?.order_items).map(shapeItem),
    };
  });
}

export async function getSalesReport(supabase, range, opts) {
  return salesReport(await loadSales(supabase, range), range, opts);
}

// ------------------------------------------------------------------------------------------------- payments
const PAY_SELECT = "id, amount_usd, payment_date, payment_method, transaction_reference, invoice_id, invoices(id, invoice_number, status, total_usd, amount_paid_usd, balance_due_usd, orders(customer_id, customers(id, name)))";

const shapePayment = (p) => {
  const inv = one(p.invoices);
  const c = one(one(inv?.orders)?.customers);
  return {
    id: p.id, amount: num(p.amount_usd), date: p.payment_date, method: (p.payment_method ?? "").trim() || null,
    transactionReference: p.transaction_reference ?? null, invoiceId: p.invoice_id, invoiceNumber: inv?.invoice_number ?? "", invoiceStatus: inv?.status ?? "",
    invoiceTotal: num(inv?.total_usd), invoicePaid: num(inv?.amount_paid_usd), invoiceBalance: num(inv?.balance_due_usd),
    customerId: c?.id ?? null, customerName: c?.name ?? null,
  };
};

const loadPayments = async (supabase, range) =>
  (await fetchAll(() => between(supabase.from("payments").select(PAY_SELECT).order("id"), "payment_date", range))).map(shapePayment);

export async function getPaymentsReport(supabase, range, today, opts) {
  const monthRange = resolveRange({ range: "month" }, new Date(`${today}T12:00:00Z`), "UTC"); // `today` is already the business-time-zone date
  const sameAsMonth = range.from === monthRange.from && range.to === monthRange.to;
  const [payments, monthPayments, openInvoices] = await Promise.all([
    loadPayments(supabase, range),
    sameAsMonth ? null : loadPayments(supabase, monthRange),
    loadOutstandingRows(supabase),
  ]);
  return paymentsReport(payments, { range, today, monthPayments: monthPayments ?? payments, openInvoices: openInvoices.filter((i) => !isCancelled(i.status) && i.balance > 0) }, opts);
}

// ----------------------------------------------------------------------------------------------- outstanding
const INV_SELECT = "id, invoice_number, status, issue_date, due_date, total_usd, amount_paid_usd, balance_due_usd, order_id, orders(id, order_number, customer_id, customers(id, name))";

async function loadOutstandingRows(supabase) {
  const rows = await fetchAll(() => supabase.from("invoices").select(INV_SELECT).order("id"));
  return rows.map((r) => {
    const o = one(r.orders);
    const c = one(o?.customers);
    return {
      id: r.id, invoiceNumber: r.invoice_number, status: r.status, issueDate: r.issue_date, dueDate: r.due_date ?? null,
      total: num(r.total_usd), paid: num(r.amount_paid_usd), balance: num(r.balance_due_usd),
      customerId: c?.id ?? null, customerName: c?.name ?? null, orderId: r.order_id, orderNumber: o?.order_number ?? "",
    };
  });
}

export async function getOutstandingReport(supabase, today, opts) {
  return outstandingReport(await loadOutstandingRows(supabase), today, opts);
}

// -------------------------------------------------------------------------------------------------- orders
export async function getOrdersReport(supabase, range, opts) {
  const rows = await fetchAll(() => between(supabase.from("orders").select("id, order_number, order_date, status, customer_id, customers(id, name), invoices(total_usd, status)").order("id"), "order_date", range));
  const orders = rows.map((o) => {
    const inv = one(o.invoices);
    const c = one(o.customers);
    return { id: o.id, orderNumber: o.order_number, orderDate: o.order_date, status: o.status, customerId: c?.id ?? o.customer_id, customerName: c?.name ?? null, invoiceTotal: inv ? num(inv.total_usd) : null, invoiceStatus: inv?.status ?? null };
  });
  return ordersReport(orders, range, opts);
}

// ------------------------------------------------------------------------------------------------ products
export async function getProductsReport(supabase, range) {
  const q = () => supabase.from("order_items")
    .select("order_id, subtype, item_description, length_label, unit, quantity, line_total_usd, hair_categories(name), orders!inner(order_date, status)")
    .order("id");
  const rows = await fetchAll(() => {
    let r = q();
    if (range.from) r = r.gte("orders.order_date", range.from);
    if (range.to) r = r.lte("orders.order_date", range.to);
    return r;
  });
  return productsReport(rows.map((r) => ({ orderId: r.order_id, orderStatus: one(r.orders)?.status ?? "", orderDate: one(r.orders)?.order_date, ...shapeItem(r) })));
}

// ---------------------------------------------------------------------------------------------- shipments
export async function getShipmentsReport(supabase, range, today, opts) {
  const rows = await fetchAll(() => between(supabase.from("shipments").select("id, shipment_number, status, courier_name, tracking_number, shipping_date, expected_delivery_date, actual_delivery_date, order_id, orders(id, order_number, customers(id, name))").order("id"), "shipping_date", range));
  const list = rows.map((s) => {
    const o = one(s.orders);
    return {
      id: s.id, shipmentNumber: s.shipment_number, status: s.status, courier: s.courier_name, trackingNumber: s.tracking_number, shippingDate: s.shipping_date,
      expectedDate: s.expected_delivery_date, actualDate: s.actual_delivery_date, orderId: s.order_id, orderNumber: o?.order_number ?? "", customerName: one(o?.customers)?.name ?? null,
    };
  });
  return shipmentsReport(list, range, today, opts);
}

// ------------------------------------------------------------------------------------------------ summary
/**
 * The six headline cards. Each uses its own source of truth and states it:
 *  Total Orders      orders in range by order_date (cancelled orders are listed in the order report, not counted as sales)
 *  Total Sales       invoices.total_usd by issue_date, cancelled invoices/orders excluded
 *  Payments Received payments.amount_usd by payment_date, payments on cancelled invoices excluded
 *  Outstanding       invoices.balance_due_usd, ALL open invoices as of today (a balance is a point-in-time figure)
 *  Total Shipments / Delivered Shipments  shipments by shipping_date
 */
export async function getSummary(supabase, range, today) {
  const [sales, payments, invoices, orders, shipments] = await Promise.all([
    loadSales(supabase, range),
    loadPayments(supabase, range),
    loadOutstandingRows(supabase),
    fetchAll(() => between(supabase.from("orders").select("id, status").order("id"), "order_date", range)),
    fetchAll(() => between(supabase.from("shipments").select("id, status").order("id"), "shipping_date", range)),
  ]);
  const validSales = sales.filter((s) => !isCancelled(s.invoiceStatus) && !isCancelled(s.orderStatus));
  const validPay = payments.filter((p) => !isCancelled(p.invoiceStatus));
  const open = invoices.filter((i) => !isCancelled(i.status) && i.balance > 0);
  const overdue = open.filter((i) => i.dueDate && i.dueDate < today);
  const sum = (rows, f) => usd(rows.reduce((s, r) => s + cents(f(r)), 0));
  return {
    range: { key: range.key, label: range.label, text: range.text, from: range.from, to: range.to },
    cards: {
      totalOrders: { value: orders.length, basis: "order date", note: `${orders.filter((o) => isCancelled(o.status)).length} cancelled` },
      totalSales: { value: sum(validSales, (s) => s.total), basis: "invoice date", note: `${validSales.length} invoices, shipping included, cancelled excluded` },
      paymentsReceived: { value: sum(validPay, (p) => p.amount), basis: "payment date", note: `${validPay.length} payments, cancelled invoices excluded` },
      outstanding: { value: sum(open, (i) => i.balance), basis: "all open invoices today", note: `${open.length} invoices, ${sum(overdue, (i) => i.balance).toFixed(2)} USD overdue` },
      totalShipments: { value: shipments.length, basis: "shipping date", note: "" },
      deliveredShipments: { value: shipments.filter((s) => s.status === "delivered").length, basis: "shipping date", note: "" },
    },
  };
}

export { NO_METHOD_LABEL };
