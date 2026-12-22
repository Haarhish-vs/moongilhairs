import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { preferencesSchema, TIMEZONES } from "@/lib/settings/schema";
import { getSettings, updatePreferences } from "@/lib/settings/service";
import { clearTimezoneCache } from "@/lib/settings/timezone";

export const dynamic = "force-dynamic";
const shape = (s) => ({ preferences: s.preferences, timezones: TIMEZONES, capabilities: s.capabilities, updatedAt: s.updatedAt });

export const GET = route(async () => ok(shape(await getSettings(await getAdminSupabase()))));

export const PATCH = route(async (request) => {
  const supabase = await getAdminSupabase();
  const parsed = preferencesSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));
  const s = await updatePreferences(supabase, parsed.data);
  clearTimezoneCache();
  for (const p of ["/dashboard", "/payments", "/settings"]) revalidatePath(p);
  return ok(shape(s));
});
