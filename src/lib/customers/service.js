import "server-only";
import { ApiError } from "@/lib/api";
import { orderInvoiceTotal } from "@/lib/dashboard/finance.js";

const COLUMNS = "id, name, phone, email, address, country, notes, created_at, updated_at";
const LIST_COLUMNS = "id, name, phone, email, created_at";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");

/** Strip characters that have meaning inside a PostgREST or()/ilike filter. */
export function sanitizeSearch(q) {
  return q.replace(/[,()"\\%*]/g, " ").replace(/\s+/g, " ").trim();
}

export async function listCustomers(supabase, { q, page, pageSize }) {
  let query = supabase.from("customers").select(LIST_COLUMNS, { count: "exact" });
  const term = sanitizeSearch(q);
  if (term) {
    const filters = [`name.ilike.*${term}*`, `email.ilike.*${term}*`, `phone.ilike.*${term}*`];
    const compact = term.replace(/[\s().-]/g, ""); // "78714 28829" also matches "7871428829"
    if (compact && compact !== term) filters.push(`phone.ilike.*${compact}*`);
    query = query.or(filters.join(","));
  }
  const from = (page - 1) * pageSize;
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(from, from + pageSize - 1);
  if (error) throw dbError();
  return { customers: data, total: count ?? 0, page, pageSize, totalPages: Math.max(1, Math.ceil((count ?? 0) / pageSize)) };
}

export async function getCustomer(supabase, id) {
  const { data, error } = await supabase.from("customers").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(404, "NOT_FOUND", "Customer not found");
  return data;
}

export async function getCustomerOrders(supabase, customerId) {
  const { data, error } = await supabase
    .from("orders")
    .select("id, order_number, order_date, status, invoices(total_usd, status)")
    .eq("customer_id", customerId)
    .order("order_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw dbError();
  return data.map((o) => ({
    id: o.id,
    orderNumber: o.order_number,
    orderDate: o.order_date,
    status: o.status,
    invoiceTotal: orderInvoiceTotal(o.invoices),
  }));
}

export async function createCustomer(supabase, input) {
  // id / created_at / updated_at come from the table defaults.
  const { data, error } = await supabase.from("customers").insert(input).select(COLUMNS).single();
  if (error) throw dbError();
  return data;
}

export async function updateCustomer(supabase, id, input) {
  const { data, error } = await supabase
    .from("customers")
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(404, "NOT_FOUND", "Customer not found");
  return data;
}
