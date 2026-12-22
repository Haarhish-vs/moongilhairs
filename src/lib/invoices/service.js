import "server-only";
import { ApiError } from "@/lib/api";
import { sanitizeSearch } from "@/lib/customers/service";
import { isCancelled } from "@/lib/dashboard/statuses.js";
import { lengthSortKey } from "@/lib/catalogue/units.js";
import { itemStyle } from "@/lib/orders/item-style.js";
import { invoiceStatus } from "@/lib/orders/money.js";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const one = (v) => (Array.isArray(v) ? v[0] : v) ?? null;
const num = (v) => Number(v ?? 0);
const cents = (v) => Math.round(num(v) * 100);

export async function getBusinessSettings(supabase) {
  const { data, error } = await supabase
    .from("business_settings")
    .select("*")
    .limit(1)
    .maybeSingle();
  if (error) throw dbError();
  return data;
}

const LIST_SELECT =
  "id, invoice_number, issue_date, due_date, status, subtotal_usd, shipping_usd, total_usd, amount_paid_usd, balance_due_usd, orders(id, order_number, customers(id, name, phone))";

/** Builds the shared filter for the list and its summary. Search: invoice number or customer name. */
async function buildFilter(supabase, { q, status, view, from, to }) {
  const term = sanitizeSearch(q);
  let orFilter = null;
  if (term) {
    const cust = await supabase.from("customers").select("id").ilike("name", `%${term}%`).limit(500);
    if (cust.error) throw dbError();
    let orderIds = [];
    if (cust.data.length) {
      const ord = await supabase.from("orders").select("id").in("customer_id", cust.data.map((c) => c.id)).limit(2000);
      if (ord.error) throw dbError();
      orderIds = ord.data.map((o) => o.id);
    }
    const parts = [`invoice_number.ilike.*${term}*`];
    if (orderIds.length) parts.push(`order_id.in.(${orderIds.join(",")})`);
    orFilter = parts.join(",");
  }
  return (query) => {
    if (orFilter) query = query.or(orFilter);
    query = view === "cancelled" ? query.ilike("status", "cancel%") : query.not("status", "ilike", "cancel%");
    if (status) query = query.eq("status", status);
    if (from) query = query.gte("issue_date", from);
    if (to) query = query.lte("issue_date", to);
    return query;
  };
}

export async function listInvoices(supabase, params) {
  const { sort, page, pageSize, view } = params;
  const apply = await buildFilter(supabase, params);
  const asc = sort === "oldest";
  const start = (page - 1) * pageSize;

  const [list, sums] = await Promise.all([
    apply(supabase.from("invoices").select(LIST_SELECT, { count: "exact" }))
      .order("issue_date", { ascending: asc })
      .order("created_at", { ascending: asc })
      .order("id", { ascending: true })
      .range(start, start + pageSize - 1),
    // Totals over EVERY matching active invoice (not just this page). Cancelled invoices never count.
    view === "active"
      ? apply(supabase.from("invoices").select("total_usd, amount_paid_usd, balance_due_usd")).limit(10000)
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (list.error || sums.error) throw dbError();

  const invoices = list.data.map((i) => {
    const order = one(i.orders);
    const c = one(order?.customers);
    return {
      id: i.id,
      invoiceNumber: i.invoice_number,
      issueDate: i.issue_date,
      dueDate: i.due_date,
      status: i.status,
      total: num(i.total_usd),
      paid: num(i.amount_paid_usd),
      balance: num(i.balance_due_usd),
      order: order ? { id: order.id, orderNumber: order.order_number } : null,
      customer: c ? { id: c.id, name: c.name, phone: c.phone } : null,
    };
  });
  const summary = sums.data
    ? {
        count: sums.data.length,
        invoiced: sums.data.reduce((s, r) => s + cents(r.total_usd), 0) / 100,
        received: sums.data.reduce((s, r) => s + cents(r.amount_paid_usd), 0) / 100,
        outstanding: sums.data.reduce((s, r) => s + cents(r.balance_due_usd), 0) / 100,
      }
    : null;
  const total = list.count ?? 0;
  return { invoices, summary, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

const DETAIL_SELECT =
  "id, invoice_number, order_id, issue_date, due_date, currency, subtotal_usd, shipping_usd, total_usd, amount_paid_usd, balance_due_usd, status, terms_and_notes, created_at, updated_at, orders(id, order_number, status, order_date, customers(id, name, phone, email, address, country), order_items(id, item_description, subtype, length_label, unit, quantity, unit_price_usd, line_total_usd, hair_categories(name))), payments(id, amount_usd, payment_date, payment_method)";

/**
 * One invoice with everything the screen and the PDF need.
 * Money comes from the saved invoice record (the issued document) and the saved order items — never from
 * hair_prices. The figures are cross-checked and any disagreement is returned as a warning, not "fixed".
 */
export async function getInvoice(supabase, id) {
  const { data: inv, error } = await supabase.from("invoices").select(DETAIL_SELECT).eq("id", id).maybeSingle();
  if (error) throw dbError();
  if (!inv) throw new ApiError(404, "NOT_FOUND", "Invoice not found");

  const order = one(inv.orders);
  const c = one(order?.customers);
  const items = arr(order?.order_items)
    .map((i) => ({
      id: i.id,
      category: one(i.hair_categories)?.name ?? i.item_description,
      subtype: i.subtype,
      style: itemStyle(i.item_description, i.subtype),
      length: i.length_label,
      unit: i.unit,
      quantity: num(i.quantity),
      unitPrice: num(i.unit_price_usd),
      lineTotal: num(i.line_total_usd),
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || String(a.style).localeCompare(String(b.style)) || lengthSortKey(a.length) - lengthSortKey(b.length));
  const payments = arr(inv.payments).map((p) => ({ id: p.id, amount: num(p.amount_usd), date: p.payment_date, method: p.payment_method }));

  const money = { subtotal: num(inv.subtotal_usd), shipping: num(inv.shipping_usd), total: num(inv.total_usd), paid: num(inv.amount_paid_usd), balance: num(inv.balance_due_usd) };
  const cancelled = isCancelled(inv.status);
  const warnings = [];
  const itemsSum = items.reduce((s, i) => s + cents(i.lineTotal), 0);
  const paymentsSum = payments.reduce((s, p) => s + cents(p.amount), 0);
  if (itemsSum !== cents(money.subtotal)) warnings.push("The invoice subtotal does not match the order items.");
  if (cents(money.subtotal) + cents(money.shipping) !== cents(money.total)) warnings.push("The invoice total is not subtotal plus shipping.");
  if (cents(money.total) - cents(money.paid) !== cents(money.balance)) warnings.push("The balance due is not total minus amount paid.");
  if (paymentsSum !== cents(money.paid)) warnings.push("The recorded payments do not add up to the amount paid on the invoice.");
  const derivedStatus = invoiceStatus(cents(money.total), cents(money.paid));
  if (!cancelled && derivedStatus !== inv.status) warnings.push(`The invoice status (${inv.status}) does not match its payments (${derivedStatus}).`);
  if (inv.currency && inv.currency !== "USD") warnings.push(`The invoice record says ${inv.currency}; all amounts are shown in USD.`);

  return {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    status: inv.status,
    cancelled,
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    currency: "USD",
    termsAndNotes: inv.terms_and_notes,
    createdAt: inv.created_at,
    updatedAt: inv.updated_at,
    ...money,
    order: order ? { id: order.id, orderNumber: order.order_number, status: order.status, orderDate: order.order_date } : null,
    customer: c ? { id: c.id, name: c.name, phone: c.phone, email: c.email, address: c.address, country: c.country } : null,
    items,
    payments,
    warnings,
    editing: { dueDate: !cancelled, terms: !cancelled },
  };
}

/** Due date and terms only; never amounts, status, number, issue date or the order link. */
export async function updateInvoice(supabase, id, input) {
  const cur = await supabase.from("invoices").select("id, issue_date, status").eq("id", id).maybeSingle();
  if (cur.error) throw dbError();
  if (!cur.data) throw new ApiError(404, "NOT_FOUND", "Invoice not found");
  if (isCancelled(cur.data.status)) throw new ApiError(409, "LOCKED", "A cancelled invoice can’t be edited.");
  if (input.due_date !== undefined && input.due_date < cur.data.issue_date) {
    throw new ApiError(400, "VALIDATION_ERROR", "The due date can’t be before the invoice date.", { due_date: "The due date can’t be before the invoice date." });
  }
  const patch = {};
  if (input.due_date !== undefined) patch.due_date = input.due_date;
  if (input.terms_and_notes !== undefined) patch.terms_and_notes = input.terms_and_notes;
  const { data, error } = await supabase.from("invoices").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("id").maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(404, "NOT_FOUND", "Invoice not found");
}
