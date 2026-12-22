import "server-only";
import { ApiError } from "@/lib/api";
import { paymentRef } from "@/lib/payments/service";
import { confirmMatches } from "./schema.js";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const NOT_FOUND = { customer: "Customer not found", order: "Order not found", payment: "Payment not found" };

function mapRpcError(error) {
  const m = String(error.message ?? "");
  if (error.code === "PGRST202" || error.code === "42883") {
    return new ApiError(503, "NOT_CONFIGURED", "Deleting needs the database update in docs/sql/008_delete_records.sql. Run it in the Supabase SQL Editor first.");
  }
  const code = /DEL_ERR:([A-Z_]+)/.exec(m)?.[1];
  if (code === "CUSTOMER_NOT_FOUND") return new ApiError(404, "NOT_FOUND", NOT_FOUND.customer);
  if (code === "ORDER_NOT_FOUND") return new ApiError(404, "NOT_FOUND", NOT_FOUND.order);
  if (code === "PAYMENT_NOT_FOUND") return new ApiError(404, "NOT_FOUND", NOT_FOUND.payment);
  return dbError();
}

async function labelOf(supabase, kind, id) {
  const q = kind === "customer" ? supabase.from("customers").select("name").eq("id", id)
    : kind === "order" ? supabase.from("orders").select("order_number").eq("id", id)
    : supabase.from("payments").select("id").eq("id", id);
  const { data, error } = await q.maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(404, "NOT_FOUND", NOT_FOUND[kind]);
  return kind === "customer" ? data.name : kind === "order" ? data.order_number : paymentRef(data.id);
}

/** kind: customer | order | payment. `confirm` must equal the record's name / order number / payment reference. */
export async function deleteRecord(supabase, kind, id, confirm) {
  const label = await labelOf(supabase, kind, id);
  if (!confirmMatches(confirm, label)) {
    throw new ApiError(400, "CONFIRM_MISMATCH", "The text you typed does not match, so nothing was deleted", { confirm: `Type exactly: ${label}` });
  }
  const fn = { customer: "delete_customer", order: "delete_order", payment: "delete_payment" }[kind];
  const arg = { customer: "customer_id", order: "order_id", payment: "payment_id" }[kind];
  const { data, error } = await supabase.rpc(fn, { p: { [arg]: id } });
  if (error) throw mapRpcError(error);
  return { deleted: kind, label, ...data };
}
