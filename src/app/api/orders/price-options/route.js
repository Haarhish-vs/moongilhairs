import { getAdminSupabase } from "@/lib/supabase/server";
import { ok, route } from "@/lib/api";
import { listPriceOptions } from "@/lib/orders/service";

export const dynamic = "force-dynamic";

// Active categories + prices straight from Supabase (never hardcoded in the browser).
export const GET = route(async () => {
  const supabase = await getAdminSupabase();
  return ok(await listPriceOptions(supabase));
});
