import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema, fieldErrors } from "@/lib/customers/schema";
import { pricesQuerySchema } from "@/lib/catalogue/schema";
import { getCategoryPrices } from "@/lib/catalogue/service";

export const dynamic = "force-dynamic";

export const GET = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) throw new ApiError(404, "NOT_FOUND", "Category not found");

  const query = pricesQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid filters", fieldErrors(query.error));

  return ok(await getCategoryPrices(supabase, id.data, query.data));
});
