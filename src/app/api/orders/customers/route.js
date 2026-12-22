import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { listQuerySchema, fieldErrors } from "@/lib/customers/schema";
import { listCustomers } from "@/lib/customers/service";

export const dynamic = "force-dynamic";

// Customer picker search (name / phone / email). Small pages: this only feeds a dropdown.
export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const parsed = listQuerySchema.safeParse({ q: request.nextUrl.searchParams.get("q") ?? "", page: 1, pageSize: 8 });
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid query", fieldErrors(parsed.error));
  const { customers, total } = await listCustomers(supabase, parsed.data);
  return ok({ customers, total });
});
