import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema, fieldErrors } from "@/lib/customers/schema";
import { updateStatusSchema } from "@/lib/orders/manage-schema";
import { updateStatus } from "@/lib/orders/manage-service";

export const dynamic = "force-dynamic";

export const PATCH = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const { id: rawId } = await ctx.params;
  const id = idSchema.safeParse(rawId);
  if (!id.success) throw new ApiError(404, "NOT_FOUND", "Order not found");

  const body = await request.json().catch(() => null);
  const parsed = updateStatusSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid order status", fieldErrors(parsed.error));

  const result = await updateStatus(supabase, id.data, parsed.data);
  revalidatePath("/orders");
  revalidatePath("/dashboard"); // pending / completed counts
  return ok(result);
});
