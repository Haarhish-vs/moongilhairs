import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth/guard";
import { getAdminSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Temporary health check. Admin-only; returns no records, keys or error internals.
export async function GET() {
  try {
    const supabase = await getAdminSupabase();
    const { error, count } = await supabase
      .from("business_settings")
      .select("*", { count: "exact", head: true });
    if (error) {
      return NextResponse.json(
        { ok: false, connected: true, table: "business_settings", error: "Table is not accessible" },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: true, connected: true, table: "business_settings", rowCount: count });
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const notConfigured = e?.message === "SUPABASE_NOT_CONFIGURED";
    return NextResponse.json(
      { ok: false, connected: false, error: notConfigured ? "Supabase is not configured" : "Database unreachable" },
      { status: 503 }
    );
  }
}
