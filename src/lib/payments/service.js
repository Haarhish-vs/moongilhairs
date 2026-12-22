import "server-only";
import { ApiError } from "@/lib/api";
import { sanitizeSearch } from "@/lib/customers/service";
import { isCancelled } from "@/lib/dashboard/statuses.js";
import { getRange, inRange } from "@/lib/dashboard/dates.js";
import { getBusinessTimezone } from "@/lib/settings/timezone";
import { NO_METHOD } from "./schema.js";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const one = (v) => (Array.isArray(v) ? v[0] : v) ?? null;
const num = (v) => Number(v ?? 0);
const cents = (v) => Math.round(num(v) * 100);
const dollars = (c) => c / 100;

/** Short human reference for a payment, derived from its UUID (payments has no separate number column). */
export const paymentRef = (id) => `PAY-${String(id).replace(/-/g, "").slice(0, 8).toUpperCase()}`;

const shapeCustomer = (c) => (c ? { id: c.id, name: c.name, phone: c.phone, email: c.email ?? null } : null);

function shapePayment(p) {
  const inv = one(p.invoices);
  const order = one(inv?.orders);
  return {
    id: p.id,
    reference: paymentRef(p.id),
    amount: num(p.amount_usd),
    date: p.payment_date,
    method: p.payment_method,
    transactionReference: p.transaction_reference,
    notes: p.notes,
    createdAt: p.created_at,
    invoice: inv ? { id: inv.id, invoiceNumber: inv.invoice_number, status: inv.status, cancelled: isCancelled(inv.status) } : null,
    order: order ? { id: order.id, orderNumber: order.order_number } : null,
    customer: shapeCustomer(one(order?.customers)),
  };
}

const LIST_SELECT =
  "id, invoice_id, amount_usd, payment_date, payment_method, transaction_reference, notes, created_at, invoices(id, invoice_number, status, orders(id, order_number, customers(id, name, phone, email)))";

export async function listPayments(supabase, { q, method, from, to, sort, page, pageSize }) {
  const term = sanitizeSearch(q);
  let orFilter = null;
  if (term) {
    // invoice number OR customer name (via orders -> invoices) OR transaction reference
    const [byNumber, byCust] = await Promise.all([
      supabase.from("invoices").select("id").ilike("invoice_number", `%${term}%`).limit(500),
      supabase.from("customers").select("id").ilike("name", `%${term}%`).limit(500),
    ]);
    if (byNumber.error || byCust.error) throw dbError();
    const invoiceIds = new Set(byNumber.data.map((r) => r.id));
    if (byCust.data.length) {
      const ord = await supabase.from("orders").select("id").in("customer_id", byCust.data.map((c) => c.id)).limit(2000);
      if (ord.error) throw dbError();
      if (ord.data.length) {
        const inv = await supabase.from("invoices").select("id").in("order_id", ord.data.map((o) => o.id)).limit(2000);
        if (inv.error) throw dbError();
        inv.data.forEach((r) => invoiceIds.add(r.id));
      }
    }
    const parts = [`transaction_reference.ilike.*${term}*`];
    if (invoiceIds.size) parts.push(`invoice_id.in.(${[...invoiceIds].join(",")})`);
    orFilter = parts.join(",");
  }
  const asc = sort === "oldest";
  const start = (page - 1) * pageSize;
  let query = supabase.from("payments").select(LIST_SELECT, { count: "exact" });
  if (orFilter) query = query.or(orFilter);
  if (method === NO_METHOD) query = query.is("payment_method", null);
  else if (method) query = query.eq("payment_method", method);
  if (from) query = query.gte("payment_date", from);
  if (to) query = query.lte("payment_date", to);
  const { data, error, count } = await query
    .order("payment_date", { ascending: asc })
    .order("created_at", { ascending: asc })
    .order("id", { ascending: true })
    .range(start, start + pageSize - 1);
  if (error) throw dbError();
  const total = count ?? 0;
  return { payments: data.map(shapePayment), total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/**
 * Received totals from the payments table (exact cents). Payments on CANCELLED invoices are excluded so
 * the figures agree with the dashboard's financial summary. Dates are business-timezone calendar dates.
 */
export async function paymentSummary(supabase, now = new Date()) {
  const { data, error } = await supabase.from("payments").select("amount_usd, payment_date, invoices(status)").limit(50000);
  if (error) throw dbError();
  const counted = data.filter((p) => !isCancelled(one(p.invoices)?.status));
  const zone = await getBusinessTimezone();
  const today = getRange("today", now, zone);
  const month = getRange("month", now, zone);
  const sumOf = (rows) => rows.reduce((s, p) => s + cents(p.amount_usd), 0);
  const t = counted.filter((p) => inRange(p.payment_date, today));
  const m = counted.filter((p) => inRange(p.payment_date, month));
  return {
    total: { amount: dollars(sumOf(counted)), count: counted.length },
    today: { amount: dollars(sumOf(t)), count: t.length, date: today.from },
    month: { amount: dollars(sumOf(m)), count: m.length, from: month.from, to: month.to },
  };
}

export async function getPayment(supabase, id) {
  const { data: p, error } = await supabase
    .from("payments")
    .select(
      "id, invoice_id, amount_usd, payment_date, payment_method, transaction_reference, notes, created_at, invoices(id, invoice_number, issue_date, due_date, status, total_usd, amount_paid_usd, balance_due_usd, orders(id, order_number, customers(id, name, phone, email, address, country)))"
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw dbError();
  if (!p) throw new ApiError(404, "NOT_FOUND", "Payment not found");

  const inv = one(p.invoices);
  const order = one(inv?.orders);
  const c = one(order?.customers);
  const history = await supabase
    .from("payments")
    .select("id, amount_usd, payment_date, payment_method, created_at")
    .eq("invoice_id", p.invoice_id)
    .order("payment_date", { ascending: true })
    .order("created_at", { ascending: true });
  if (history.error) throw dbError();

  return {
    id: p.id,
    reference: paymentRef(p.id),
    amount: num(p.amount_usd),
    date: p.payment_date,
    method: p.payment_method,
    transactionReference: p.transaction_reference,
    notes: p.notes,
    createdAt: p.created_at,
    invoice: inv
      ? {
          id: inv.id, invoiceNumber: inv.invoice_number, issueDate: inv.issue_date, dueDate: inv.due_date, status: inv.status,
          cancelled: isCancelled(inv.status), total: num(inv.total_usd), paid: num(inv.amount_paid_usd), balance: num(inv.balance_due_usd),
        }
      : null,
    order: order ? { id: order.id, orderNumber: order.order_number } : null,
    customer: c ? { ...shapeCustomer(c), address: c.address ?? null, country: c.country ?? null } : null,
    history: history.data.map((h) => ({ id: h.id, reference: paymentRef(h.id), amount: num(h.amount_usd), date: h.payment_date, method: h.payment_method, current: h.id === p.id })),
  };
}

const PICK_SELECT = "id, invoice_number, issue_date, due_date, status, total_usd, amount_paid_usd, balance_due_usd, orders(id, order_number, customers(id, name, phone, email, address, country))";

function shapeInvoice(i) {
  const order = one(i.orders);
  const c = one(order?.customers);
  return {
    id: i.id,
    invoiceNumber: i.invoice_number,
    issueDate: i.issue_date,
    dueDate: i.due_date,
    status: i.status,
    cancelled: isCancelled(i.status),
    total: num(i.total_usd),
    paid: num(i.amount_paid_usd),
    balance: num(i.balance_due_usd),
    order: order ? { id: order.id, orderNumber: order.order_number } : null,
    customer: c ? { ...shapeCustomer(c), address: c.address ?? null, country: c.country ?? null } : null,
  };
}

/** Invoices the admin can pick when recording a payment: not cancelled, with a balance. `id` loads one specific invoice. */
export async function pickInvoices(supabase, { q, id }) {
  if (id) {
    const { data, error } = await supabase.from("invoices").select(PICK_SELECT).eq("id", id).maybeSingle();
    if (error) throw dbError();
    if (!data) throw new ApiError(404, "NOT_FOUND", "Invoice not found");
    return { invoices: [shapeInvoice(data)] };
  }
  const term = sanitizeSearch(q);
  let query = supabase.from("invoices").select(PICK_SELECT).not("status", "ilike", "cancel%").gt("balance_due_usd", 0);
  if (term) {
    const cust = await supabase.from("customers").select("id").ilike("name", `%${term}%`).limit(200);
    if (cust.error) throw dbError();
    let orderIds = [];
    if (cust.data.length) {
      const ord = await supabase.from("orders").select("id").in("customer_id", cust.data.map((c) => c.id)).limit(1000);
      if (ord.error) throw dbError();
      orderIds = ord.data.map((o) => o.id);
    }
    const parts = [`invoice_number.ilike.*${term}*`];
    if (orderIds.length) parts.push(`order_id.in.(${orderIds.join(",")})`);
    query = query.or(parts.join(","));
  }
  const { data, error } = await query.order("issue_date", { ascending: false }).order("created_at", { ascending: false }).limit(20);
  if (error) throw dbError();
  return { invoices: data.map(shapeInvoice) };
}

function mapRpcError(error) {
  const msg = String(error.message ?? "");
  if (error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(msg)) {
    return new ApiError(503, "NOT_CONFIGURED", "Recording payments isn’t set up yet: the database function record_payment is not installed.");
  }
  const m = /PAY_ERR:([A-Z_]+)/.exec(msg);
  if (m) {
    switch (m[1]) {
      case "INVOICE_NOT_FOUND": return new ApiError(404, "NOT_FOUND", "Invoice not found");
      case "INVOICE_CANCELLED": return new ApiError(409, "INVOICE_CANCELLED", "This invoice is cancelled and can’t accept payments.");
      case "EXCEEDS_BALANCE": return new ApiError(400, "VALIDATION_ERROR", "The payment is more than the outstanding balance.", { amount: "The payment is more than the outstanding balance." });
      case "INVALID_AMOUNT": return new ApiError(400, "VALIDATION_ERROR", "Enter a valid USD amount.", { amount: "Enter a valid USD amount." });
      case "INVALID_DATE": return new ApiError(400, "VALIDATION_ERROR", "Enter a valid payment date.", { payment_date: "Enter a valid payment date." });
      case "DUPLICATE": return new ApiError(409, "DUPLICATE", "An identical payment was just recorded. Check the payment list before trying again.");
    }
  }
  return dbError();
}

/**
 * Records one payment atomically through the database function record_payment (row lock + recalculation +
 * invoice update in one transaction). The checks before the call only exist to give precise messages; the
 * function re-checks everything under the lock, so a race can never overpay an invoice.
 */
export async function recordPayment(supabase, input) {
  const inv = await supabase.from("invoices").select("id, status, total_usd").eq("id", input.invoice_id).maybeSingle();
  if (inv.error) throw dbError();
  if (!inv.data) throw new ApiError(404, "NOT_FOUND", "Invoice not found");
  if (isCancelled(inv.data.status)) throw new ApiError(409, "INVOICE_CANCELLED", "This invoice is cancelled and can’t accept payments.");
  const sums = await supabase.from("payments").select("amount_usd").eq("invoice_id", inv.data.id);
  if (sums.error) throw dbError();
  const balanceCents = cents(inv.data.total_usd) - sums.data.reduce((s, p) => s + cents(p.amount_usd), 0);
  if (balanceCents <= 0) throw new ApiError(409, "ALREADY_PAID", "This invoice is already fully paid.");
  if (input.amount > balanceCents) {
    const msg = `The payment is more than the outstanding balance of $${(balanceCents / 100).toFixed(2)}.`;
    throw new ApiError(400, "VALIDATION_ERROR", msg, { amount: msg });
  }

  const { data, error } = await supabase.rpc("record_payment", {
    p: {
      invoice_id: input.invoice_id,
      amount_usd: (input.amount / 100).toFixed(2),
      payment_date: input.payment_date,
      payment_method: input.payment_method ?? null,
      transaction_reference: input.transaction_reference ?? null,
      notes: input.notes ?? null,
    },
  });
  if (error) throw mapRpcError(error);
  const invoice = data.invoice;
  return {
    payment: { id: data.payment.id, reference: paymentRef(data.payment.id), amount: num(data.payment.amount_usd), date: data.payment.payment_date },
    invoice: { id: invoice.id, invoiceNumber: invoice.invoice_number, status: invoice.status, total: num(invoice.total_usd), paid: num(invoice.amount_paid_usd), balance: num(invoice.balance_due_usd) },
  };
}
