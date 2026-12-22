// Report date ranges. Every date column used by the reports (order_date, issue_date, due_date, payment_date,
// shipping_date ...) is a plain calendar DATE, so ranges are YYYY-MM-DD strings computed in the BUSINESS
// timezone (default Asia/Kolkata, override with BUSINESS_TIMEZONE). No UTC shifting, no Date-object comparisons.
// Pure module (no server-only imports) so it can be unit tested.

export const RANGE_KEYS = ["today", "yesterday", "week", "last_week", "month", "last_month", "year", "all", "custom"];
export const RANGE_LABELS = {
  today: "Today", yesterday: "Yesterday", week: "This Week", last_week: "Last Week", month: "This Month",
  last_month: "Last Month", year: "This Year", all: "All Time", custom: "Custom Range",
};
export const DEFAULT_TIMEZONE = "Asia/Kolkata";
export const MAX_CUSTOM_DAYS = 3660;

const pad = (n) => String(n).padStart(2, "0");
export const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const parse = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const addDays = (ymd, n) => {
  const d = parse(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
};
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

export function isValidYmd(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const todayIn = (now = new Date(), tz = DEFAULT_TIMEZONE) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const inRange = (ymd, { from, to }) => !!ymd && (!from || ymd >= from) && (!to || ymd <= to);
export const monthOf = (ymd) => ymd.slice(0, 7);
const monday = (ymd) => addDays(ymd, -((parse(ymd).getUTCDay() + 6) % 7)); // weeks run Monday-Sunday

/** -> { key, label, text, from, to, today }. `from`/`to` are inclusive YYYY-MM-DD or null (all time). */
export function resolveRange({ range = "month", from, to } = {}, now = new Date(), tz = DEFAULT_TIMEZONE) {
  const today = todayIn(now, tz);
  const t = parse(today);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  const monthStart = (yy, mm) => fmt(new Date(Date.UTC(yy, mm, 1)));
  const monthEnd = (yy, mm) => fmt(new Date(Date.UTC(yy, mm + 1, 0)));
  let a;
  let b;
  switch (range) {
    case "today": a = b = today; break;
    case "yesterday": a = b = addDays(today, -1); break;
    case "week": a = monday(today); b = addDays(a, 6); break;
    case "last_week": a = addDays(monday(today), -7); b = addDays(a, 6); break;
    case "month": a = monthStart(y, m); b = monthEnd(y, m); break;
    case "last_month": a = monthStart(y, m - 1); b = monthEnd(y, m - 1); break;
    case "year": a = `${y}-01-01`; b = `${y}-12-31`; break;
    case "all": a = b = null; break;
    case "custom":
      if (!isValidYmd(from) || !isValidYmd(to) || from > to) throw new Error("Invalid custom range");
      if (daysBetween(from, to) > MAX_CUSTOM_DAYS) throw new Error("Custom range too long");
      a = from; b = to; break;
    default: throw new Error("Invalid range");
  }
  const label = RANGE_LABELS[range];
  return { key: range, label, text: a ? (a === b ? `${label} (${a})` : `${label} (${a} to ${b})`) : label, from: a, to: b, today };
}

export function eachDay(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function eachMonth(fromYm, toYm) {
  const out = [];
  let [y, m] = fromYm.split("-").map(Number);
  const [ty, tm] = toYm.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}
