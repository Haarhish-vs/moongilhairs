import { getAdminSupabase } from "@/lib/supabase/server";
import { ok, route } from "@/lib/api";
import { paymentSummary } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const supabase = await getAdminSupabase();
  return ok(await paymentSummary(supabase));
});
