import { getAdminSupabase } from "@/lib/supabase/server";
import { ok, route } from "@/lib/api";
import { readReportQuery } from "@/lib/reports/request";
import { getOutstandingReport } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const { query, range } = await readReportQuery(request, "outstanding");
  const result = await getOutstandingReport(supabase, range.today, query);
  return ok({ range: { key: range.key, label: range.label, text: range.text, from: range.from, to: range.to, today: range.today }, report: result });
});
