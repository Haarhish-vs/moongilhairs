// Order statuses allowed by the database CHECK constraint:
// pending, confirmed, processing, completed, cancelled.
export const OPEN_ORDER_STATUSES = ["pending", "confirmed", "processing"];
export const COMPLETED_ORDER_STATUSES = ["completed"];

/** Invoice statuses seen: unpaid, partially_paid, ... Anything starting with "cancel" is excluded from money totals. */
export function isCancelled(status) {
  return /^cancel/i.test(String(status ?? ""));
}
