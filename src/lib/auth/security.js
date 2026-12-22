import "server-only";
import { createClient } from "@supabase/supabase-js";

// Admin credential state stored in the optional `admin_security` table (docs/sql/006_settings.sql):
//   password_hash         bcrypt hash set by "Change password" (takes over from ADMIN_PASSWORD_HASH)
//   sessions_valid_after  sessions issued before this moment are rejected (signs out other devices)
// Until that table has a row, login keeps using ADMIN_PASSWORD_HASH exactly as before.
// This runs before/without a session (login), so it uses its own server-only client; nothing here is exported
// to browser code and it only ever reads this one table.
const TTL_MS = 15_000;
const state = (globalThis.__adminSecurity ??= { value: undefined, at: 0, seenRow: false });

const MISSING_TABLE = new Set(["42P01", "PGRST205", "PGRST204"]);

function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export function clearAdminSecurityCache() {
  state.value = undefined;
  state.at = 0;
}

/**
 * -> { hash, changedAt, validAfterMs } when a row exists, null when the table/row does not exist yet.
 * On any other database error: rethrows if this server has already seen a row (fail closed, so a database
 * outage can never bring back an old env password), otherwise returns null (fail open: env hash still applies).
 */
export async function loadAdminSecurity() {
  if (state.value !== undefined && Date.now() - state.at < TTL_MS) return state.value;
  const db = client();
  if (!db) return null;
  const { data, error } = await db.from("admin_security").select("password_hash, password_changed_at, sessions_valid_after").eq("id", 1).maybeSingle();
  if (error) {
    if (MISSING_TABLE.has(error.code)) { state.value = null; state.at = Date.now(); return null; }
    if (state.seenRow) throw new Error("ADMIN_SECURITY_UNAVAILABLE");
    return null;
  }
  state.value = data
    ? { hash: data.password_hash, changedAt: data.password_changed_at, validAfterMs: Math.floor(new Date(data.sessions_valid_after).getTime() / 1000) * 1000 }
    : null;
  if (data) state.seenRow = true;
  state.at = Date.now();
  return state.value;
}

/** Stores a new hash and invalidates every earlier session. Returns the new "valid after" in ms. */
export async function saveAdminPassword(hash) {
  const db = client();
  if (!db) throw new Error("SUPABASE_NOT_CONFIGURED");
  const now = new Date();
  const { error } = await db.from("admin_security").upsert({ id: 1, password_hash: hash, password_changed_at: now.toISOString(), sessions_valid_after: now.toISOString() }, { onConflict: "id" });
  if (error) {
    const e = new Error(MISSING_TABLE.has(error.code) ? "ADMIN_SECURITY_NOT_CONFIGURED" : "ADMIN_SECURITY_WRITE_FAILED");
    e.code = error.code;
    throw e;
  }
  clearAdminSecurityCache();
  state.seenRow = true;
  return Math.floor(now.getTime() / 1000) * 1000;
}
