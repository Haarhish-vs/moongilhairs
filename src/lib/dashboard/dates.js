// Business-date handling. Database date columns (order_date, issue_date, payment_date)
// are plain calendar dates, so ranges are computed as YYYY-MM-DD strings in the business
// timezone (default Asia/Kolkata, override with BUSINESS_TIMEZONE) — no UTC shifting.
export const RANGES = ["today", "week", "month", "all"];
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const addDays = (ymd, n) => {
  const d = parse(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
};

export function todayInTimezone(now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Inclusive range {from,to} as YYYY-MM-DD, or {from:null,to:null} for "all". Weeks run Monday–Sunday. */
export function getRange(range, now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const today = todayInTimezone(now, timeZone);
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "week": {
      const dow = parse(today).getUTCDay(); // 0 = Sunday
      const monday = addDays(today, -((dow + 6) % 7));
      return { from: monday, to: addDays(monday, 6) };
    }
    case "month": {
      const d = parse(today);
      const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
      return { from: fmt(first), to: fmt(last) };
    }
    case "all":
      return { from: null, to: null };
    default:
      throw new Error("Invalid range");
  }
}

export const inRange = (ymd, { from, to }) => !!ymd && (!from || ymd >= from) && (!to || ymd <= to);
