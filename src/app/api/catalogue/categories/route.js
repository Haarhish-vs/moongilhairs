import { getAdminSupabase } from "@/lib/supabase/server";
import { ok, route } from "@/lib/api";
import { listCategories } from "@/lib/catalogue/service";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const supabase = await getAdminSupabase(); // verifies the admin session
  return ok({ categories: await listCategories(supabase) });
});
