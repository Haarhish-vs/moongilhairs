const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatUSD = (n) => usd.format(Number(n ?? 0));

/** Format a YYYY-MM-DD calendar date without any timezone shifting. */
export function formatDate(ymd, opts = { day: "numeric", month: "short", year: "numeric" }) {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const BUSINESS_TZ = process.env.NEXT_PUBLIC_BUSINESS_TIMEZONE || "Asia/Kolkata";

/** Format a timestamptz (ISO string) as a business-timezone date, optionally with time. */
export function formatTimestamp(iso, withTime = false) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric", month: "short", year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: BUSINESS_TZ,
  }).format(new Date(iso));
}

/** Today's calendar date (YYYY-MM-DD) in the business timezone. */
export const todayYMD = () => new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
