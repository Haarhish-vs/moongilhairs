import "server-only";
import { ApiError } from "@/lib/api";
import { sanitizeSearch } from "@/lib/customers/service";
import { isCancelled } from "@/lib/dashboard/statuses.js";
import { lengthSortKey } from "@/lib/catalogue/units.js";
import { itemStyle } from "./item-style.js";
import { canTransition, needsConfirmation } from "./status.js";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const num = (v) => Number(v ?? 0);

const cents = (v) => Math.round(num(v) * 100);

/** The invoice that counts for an order: the first one that is not cancelled. */
const liveInvoice = (invoices) => arr(invoices).find((i) => !isCancelled(i.status)) ?? null;

const summarizeInvoice = (inv) =>
  inv && {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    status: inv.status,
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    subtotal: num(inv.subtotal_usd),
    shipping: num(inv.shipping_usd),
    total: num(inv.total_usd),
    paid: num(inv.amount_paid_usd),
    balance: num(inv.balance_due_usd),
  };

const LIST_SELECT =
  "id, order_number, order_date, status, created_at, customers(id, name, phone), invoices(id, invoice_number, status, subtotal_usd, shipping_usd, total_usd, amount_paid_usd, balance_due_usd), order_items(count)";

export async function listOrders(supabase, { q, status, from, to, sort, page, pageSize }) {
  let query = supabase.from("orders").select(LIST_SELECT, { count: "exact" });

  const term = sanitizeSearch(q);
  if (term) {
    // order number, or any customer whose name / phone matches (phone also matched ignoring separators)
    const compact = term.replace(/[\s().-]/g, "");
    const custFilters = [`name.ilike.*${term}*`, `phone.ilike.*${term}*`];
    if (compact && compact !== term) custFilters.push(`phone.ilike.*${compact}*`);
    const cust = await supabase.from("customers").select("id").or(custFilters.join(",")).limit(500);
    if (cust.error) throw dbError();
    const filters = [`order_number.ilike.*${term}*`];
    if (cust.data.length) filters.push(`customer_id.in.(${cust.data.map((c) => c.id).join(",")})`);
    query = query.or(filters.join(","));
  }
  if (status) query = query.eq("status", status);
  if (from) query = query.gte("order_date", from);
  if (to) query = query.lte("order_date", to);

  const asc = sort === "oldest";
  const start = (page - 1) * pageSize;
  const { data, count, error } = await query
    .order("order_date", { ascending: asc })
    .order("created_at", { ascending: asc })
    .order("id", { ascending: true })
    .range(start, start + pageSize - 1);
  if (error) throw dbError();

  const orders = data.map((o) => {
    const c = Array.isArray(o.customers) ? o.customers[0] : o.customers;
    return {
      id: o.id,
      orderNumber: o.order_number,
      orderDate: o.order_date,
      status: o.status,
      customer: c ? { id: c.id, name: c.name, phone: c.phone } : null,
      itemCount: arr(o.order_items)[0]?.count ?? 0,
      invoice: summarizeInvoice(liveInvoice(o.invoices)),
    };
  });
  return { orders, total: count ?? 0, page, pageSize, totalPages: Math.max(1, Math.ceil((count ?? 0) / pageSize)) };
}

const DETAIL_SELECT =
  "id, order_number, order_date, status, notes, created_at, updated_at, customers(id, name, phone, email, address, country), order_items(id, category_id, hair_price_id, item_description, subtype, length_label, unit, quantity, unit_price_usd, line_total_usd, hair_categories(name)), invoices(id, invoice_number, status, issue_date, due_date, subtotal_usd, shipping_usd, total_usd, amount_paid_usd, balance_due_usd, payments(id, amount_usd, payment_date, payment_method))";

/**
 * Full order. Items always use the unit price SAVED in order_items; hair_prices is never consulted,
 * so later catalogue edits cannot change an old order.
 */
export async function getOrder(supabase, id) {
  const { data: o, error } = await supabase.from("orders").select(DETAIL_SELECT).eq("id", id).maybeSingle();
  if (error) throw dbError();
  if (!o) throw new ApiError(404, "NOT_FOUND", "Order not found");

  const c = Array.isArray(o.customers) ? o.customers[0] : o.customers;
  const items = arr(o.order_items)
    .map((i) => {
      const cat = Array.isArray(i.hair_categories) ? i.hair_categories[0] : i.hair_categories;
      return {
        id: i.id,
        category: cat?.name ?? i.item_description,
        subtype: i.subtype,
        style: itemStyle(i.item_description, i.subtype),
        length: i.length_label,
        unit: i.unit,
        quantity: num(i.quantity),
        unitPrice: num(i.unit_price_usd),
        lineTotal: num(i.line_total_usd),
      };
    })
    .sort((a, b) => a.category.localeCompare(b.category) || String(a.subtype).localeCompare(String(b.subtype)) || lengthSortKey(a.length) - lengthSortKey(b.length));

  const rawInvoice = liveInvoice(o.invoices);
  const invoice = summarizeInvoice(rawInvoice);
  const payments = arr(rawInvoice?.payments).map((p) => ({ id: p.id, amount: num(p.amount_usd), date: p.payment_date, method: p.payment_method }));

  const itemsSubtotalCents = items.reduce((s, i) => s + cents(i.lineTotal), 0);
  const warnings = [];
  if (invoice && itemsSubtotalCents !== cents(invoice.subtotal)) warnings.push("The invoice subtotal does not match the order items. Please review before changing anything.");
  if (invoice && payments.length && payments.reduce((s, p) => s + cents(p.amount), 0) !== cents(invoice.paid)) warnings.push("The recorded payments do not add up to the invoice’s paid amount.");

  return {
    id: o.id,
    orderNumber: o.order_number,
    orderDate: o.order_date,
    status: o.status,
    notes: o.notes,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    customer: c ? { id: c.id, name: c.name, phone: c.phone, email: c.email, address: c.address, country: c.country } : null,
    items,
    invoice,
    payments,
    // Money shown on screen: from the invoice when there is one; otherwise just the items subtotal.
    financials: invoice
      ? { source: "invoice", subtotal: invoice.subtotal, shipping: invoice.shipping, total: invoice.total, paid: invoice.paid, balance: invoice.balance }
      : { source: "items", subtotal: itemsSubtotalCents / 100, shipping: 0, total: itemsSubtotalCents / 100, paid: 0, balance: null },
    // What may be edited, and why not (shown to the admin).
    editing: {
      notes: true,
      customer: !arr(o.invoices).length,
      items: false,
      reason: arr(o.invoices).length
        ? "This order has an invoice, so its items, prices, quantities, date and customer are locked. They are part of the invoice record. Notes can still be edited."
        : "Items and quantities can’t be edited after an order is saved.",
    },
    warnings,
  };
}

/** Notes (always) and customer (only when the order has no invoice, after explicit confirmation). */
export async function updateOrder(supabase, id, input) {
  const cur = await supabase.from("orders").select("id, customer_id, invoices(id)").eq("id", id).maybeSingle();
  if (cur.error) throw dbError();
  if (!cur.data) throw new ApiError(404, "NOT_FOUND", "Order not found");

  const patch = {};
  if (input.notes !== undefined) patch.notes = input.notes;

  if (input.customer_id !== undefined && input.customer_id !== cur.data.customer_id) {
    if (arr(cur.data.invoices).length) {
      throw new ApiError(409, "LOCKED", "The customer can’t be changed because this order already has an invoice.");
    }
    const cust = await supabase.from("customers").select("id").eq("id", input.customer_id).maybeSingle();
    if (cust.error) throw dbError();
    if (!cust.data) throw new ApiError(400, "VALIDATION_ERROR", "Customer not found", { customer_id: "Customer not found" });
    if (input.confirm !== true) throw new ApiError(409, "CONFIRMATION_REQUIRED", "Please confirm the customer change.");
    patch.customer_id = input.customer_id;
  }
  if (Object.keys(patch).length === 0) return { changed: false };

  const { data, error } = await supabase.from("orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("id").maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(404, "NOT_FOUND", "Order not found");
  return { changed: true };
}

/** Status only: invoices and payments are never read or written here. */
export async function updateStatus(supabase, id, { status, confirm }) {
  const cur = await supabase.from("orders").select("id, status").eq("id", id).maybeSingle();
  if (cur.error) throw dbError();
  if (!cur.data) throw new ApiError(404, "NOT_FOUND", "Order not found");
  const from = cur.data.status;

  if (from === status) throw new ApiError(400, "VALIDATION_ERROR", `The order is already ${status}.`, { status: `The order is already ${status}.` });
  if (!canTransition(from, status)) throw new ApiError(409, "INVALID_TRANSITION", `An order that is ${from} can’t be changed to ${status}.`);
  if (needsConfirmation(from, status) && confirm !== true) throw new ApiError(409, "CONFIRMATION_REQUIRED", "Please confirm this status change.");

  // Guard against two admins changing the status at once: only update if it is still what we read.
  const { data, error } = await supabase
    .from("orders")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", from)
    .select("id, status, updated_at")
    .maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(409, "CONFLICT", "This order was changed by someone else. Please reload and try again.");
  return { id: data.id, status: data.status, previousStatus: from, updatedAt: data.updated_at };
}
