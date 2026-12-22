import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema, fieldErrors } from "@/lib/customers/schema";
import { getPayment } from "@/lib/payments/service";
import { deleteBodySchema } from "@/lib/deletion/schema";
import { deleteRecord } from "@/lib/deletion/service";

export const dynamic = "force-dynamic";

async function parseId(ctx) {
  const { id } = await ctx.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "Payment not found");
  return parsed.data;
}

// Payments cannot be edited. A wrong payment is deleted (the invoice balance is recalculated) and re-recorded.
export const GET = route(async (_request, ctx) => {
  const supabase = await getAdminSupabase();
  return ok(await getPayment(supabase, await parseId(ctx)));
});

// Permanent delete (the removed rows are first copied into deleted_records so an admin can recover them).
export const DELETE = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = await parseId(ctx);
  const parsed = deleteBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Type the name shown to confirm", fieldErrors(parsed.error));
  const result = await deleteRecord(supabase, "payment", id, parsed.data.confirm);
  for (const p of ["/dashboard", "/customers", "/orders", "/invoices", "/payments", "/reports"]) revalidatePath(p);
  return ok(result);
});
