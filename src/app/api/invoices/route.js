import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { invoiceListQuerySchema } from "@/lib/invoices/schema";
import { listInvoices } from "@/lib/invoices/service";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  for (const k of Object.keys(params)) if (params[k] === "") delete params[k];
  const parsed = invoiceListQuerySchema.safeParse(params);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid filters", fieldErrors(parsed.error));
  return ok(await listInvoices(supabase, parsed.data));
});
