import "server-only";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth/guard";

// SERVER ONLY. The secret key bypasses RLS, so the client is never exported directly:
// the only way to obtain it is getAdminSupabase(), which requires a valid admin session.
// "server-only" makes the build fail if this file is ever imported from browser code.
function build() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("SUPABASE_NOT_CONFIGURED");
  // Custom admin auth is used, so Supabase Auth sessions are disabled entirely.
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Supabase client for all database access. Throws AuthError without a valid admin session. */
export async function getAdminSupabase() {
  await requireAdmin();
  return build();
}
