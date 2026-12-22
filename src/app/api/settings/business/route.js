import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { businessSchema } from "@/lib/settings/schema";
import { getSettings, updateBusiness } from "@/lib/settings/service";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const s = await getSettings(await getAdminSupabase());
  return ok({ business: s.business, logo: s.logo, capabilities: s.capabilities, updatedAt: s.updatedAt });
});

export const PATCH = route(async (request) => {
  const supabase = await getAdminSupabase();
  const parsed = businessSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));
  const s = await updateBusiness(supabase, parsed.data);
  for (const p of ["/settings", "/invoices"]) revalidatePath(p);
  return ok({ business: s.business, logo: s.logo, capabilities: s.capabilities, updatedAt: s.updatedAt });
});
