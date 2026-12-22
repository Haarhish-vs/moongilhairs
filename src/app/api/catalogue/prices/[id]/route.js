import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema, fieldErrors } from "@/lib/customers/schema";
import { updatePriceSchema } from "@/lib/catalogue/schema";
import { updatePrice } from "@/lib/catalogue/service";

export const dynamic = "force-dynamic";

// Edits ONLY price_usd and is_active of one price entry. Prices are never deleted, and order
// items / invoices keep their own snapshot of the unit price, so history is never affected.
export const PATCH = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) throw new ApiError(404, "NOT_FOUND", "Price not found");

  const body = await request.json().catch(() => null);
  const parsed = updatePriceSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));

  const result = await updatePrice(supabase, id.data, parsed.data);
  if (result.changed) revalidatePath("/catalogue");
  return ok(result);
});
