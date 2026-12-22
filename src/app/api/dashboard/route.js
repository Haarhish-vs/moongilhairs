import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError } from "@/lib/auth/guard";
import { getAdminSupabase } from "@/lib/supabase/server";
import { loadDashboard } from "@/lib/dashboard/service";
import { RANGES } from "@/lib/dashboard/dates";

export const dynamic = "force-dynamic";

const query = z.object({ range: z.enum(RANGES).default("month") });

export async function GET(request) {
  const parsed = query.safeParse({ range: request.nextUrl.searchParams.get("range") ?? undefined });
  if (!parsed.success) return NextResponse.json({ error: "Invalid range" }, { status: 400 });

  try {
    const supabase = await getAdminSupabase(); // verifies the admin session
    const data = await loadDashboard(supabase, parsed.data.range);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: "Dashboard data is temporarily unavailable" }, { status: 503 });
  }
}
