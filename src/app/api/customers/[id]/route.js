import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema, updateCustomerSchema, fieldErrors } from "@/lib/customers/schema";
import { deleteBodySchema } from "@/lib/deletion/schema";
import { deleteRecord } from "@/lib/deletion/service";
import { getCustomer, getCustomerOrders, updateCustomer } from "@/lib/customers/service";

export const dynamic = "force-dynamic";

async function parseId(ctx) {
  const { id } = await ctx.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "Customer not found"); // malformed id == not found
  return parsed.data;
}

export const GET = route(async (_request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = await parseId(ctx);
  const [customer, orders] = await Promise.all([getCustomer(supabase, id), getCustomerOrders(supabase, id)]);
  return ok({ customer, orders });
});

export const PATCH = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = await parseId(ctx);
  const body = await request.json().catch(() => null);
  const parsed = updateCustomerSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));

  const customer = await updateCustomer(supabase, id, parsed.data);
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  return ok(customer);
});

// Permanent delete (the removed rows are first copied into deleted_records so an admin can recover them).
export const DELETE = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = await parseId(ctx);
  const parsed = deleteBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Type the name shown to confirm", fieldErrors(parsed.error));
  const result = await deleteRecord(supabase, "customer", id, parsed.data.confirm);
  for (const p of ["/dashboard", "/customers", "/orders", "/invoices", "/payments", "/reports"]) revalidatePath(p);
  return ok(result);
});
