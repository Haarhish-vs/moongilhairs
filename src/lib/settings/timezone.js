import "server-only";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_TIMEZONE } from "../dashboard/dates.js";
import { isValidTimezone } from "./schema.js";

// The business time zone used by server-side "today / this week / this month" logic (dashboard, payments, reports).
// Source order: business_settings.business_timezone (once docs/sql/006 is installed) -> BUSINESS_TIMEZONE env -> Asia/Kolkata.
// Cached for 30 s; changed values apply to the next request on every server within that time.
const cache = (globalThis.__bizTz ??= { tz: null, at: 0 });
export const clearTimezoneCache = () => { cache.tz = null; cache.at = 0; };

export async function getBusinessTimezone() {
  if (cache.tz && Date.now() - cache.at < 30_000) return cache.tz;
  let tz = process.env.BUSINESS_TIMEZONE || DEFAULT_TIMEZONE;
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (url && key) {
      const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { data, error } = await db.from("business_settings").select("business_timezone").order("id").limit(1).maybeSingle();
      if (!error && data?.business_timezone && isValidTimezone(data.business_timezone)) tz = data.business_timezone;
    }
  } catch { /* keep the fallback */ }
  cache.tz = tz;
  cache.at = Date.now();
  return tz;
}
