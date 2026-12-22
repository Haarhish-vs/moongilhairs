import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema } from "@/lib/customers/schema";
import { getPayment } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

// Payments are financial records: read-only here. No PATCH or DELETE exists by design.
export const GET = route(async (_request, ctx) => {
  const supabase = await getAdminSupabase();
  const { id } = await ctx.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "Payment not found");
  return ok(await getPayment(supabase, parsed.data));
});
