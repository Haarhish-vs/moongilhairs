import { getAdminSupabase } from "@/lib/supabase/server";
import { ok, route } from "@/lib/api";
import { readReportQuery } from "@/lib/reports/request";
import { getSummary } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const { range } = await readReportQuery(request, "summary");
  return ok(await getSummary(supabase, range, range.today));
});
