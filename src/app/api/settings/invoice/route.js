import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { invoiceSettingsSchema } from "@/lib/settings/schema";
import { getSettings, updateInvoiceSettings } from "@/lib/settings/service";

export const dynamic = "force-dynamic";
const shape = (s) => ({ invoice: s.invoice, business: s.business, logo: s.logo, capabilities: s.capabilities, currency: s.preferences.currency, updatedAt: s.updatedAt });

export const GET = route(async () => ok(shape(await getSettings(await getAdminSupabase()))));

// Changes apply to invoices created AFTER saving. Existing invoices keep their saved terms and numbers.
export const PATCH = route(async (request) => {
  const supabase = await getAdminSupabase();
  const parsed = invoiceSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));
  const s = await updateInvoiceSettings(supabase, parsed.data);
  revalidatePath("/settings");
  return ok(shape(s));
});
