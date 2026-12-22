import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { invoicePickerQuerySchema } from "@/lib/payments/schema";
import { pickInvoices } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  for (const k of Object.keys(params)) if (params[k] === "") delete params[k];
  const parsed = invoicePickerQuerySchema.safeParse(params);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "Invoice not found"); // malformed id == not found
  return ok(await pickInvoices(supabase, parsed.data));
});
