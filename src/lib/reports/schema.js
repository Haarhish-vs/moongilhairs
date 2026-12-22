import { z } from "zod";
import { RANGE_KEYS, isValidYmd, daysBetween, MAX_CUSTOM_DAYS } from "./range.js";

export const REPORTS = ["sales", "payments", "outstanding", "orders", "products", "shipments"];
export const ORDER_STATUSES = ["pending", "confirmed", "processing", "completed", "cancelled"]; // orders_status_check
export const SHIPMENT_STATUSES = ["ready_for_dispatch", "dispatched", "in_transit", "out_for_delivery", "delivered", "delayed", "returned", "cancelled"];
export const SORTS = ["date_desc", "date_asc", "total_desc", "total_asc", "due_asc", "due_desc", "balance_desc", "balance_asc"];

const ymd = z.string().refine(isValidYmd, "Use a valid date in YYYY-MM-DD format");

/** One query schema for every report endpoint; each endpoint reads the fields that apply to it. */
export const reportQuerySchema = z
  .object({
    range: z.enum(RANGE_KEYS).optional(),
    from: ymd.optional(),
    to: ymd.optional(),
    q: z.string().trim().max(100).optional().default(""),
    status: z.string().trim().max(30).optional(),
    method: z.string().trim().min(1).max(50).optional(),
    sort: z.enum(SORTS).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .superRefine((v, ctx) => {
    if (v.range === "custom") {
      if (!v.from) ctx.addIssue({ code: "custom", path: ["from"], message: "Select a start date" });
      if (!v.to) ctx.addIssue({ code: "custom", path: ["to"], message: "Select an end date" });
      if (v.from && v.to) {
        if (v.from > v.to) ctx.addIssue({ code: "custom", path: ["from"], message: "The start date must not be after the end date" });
        else if (daysBetween(v.from, v.to) > MAX_CUSTOM_DAYS) ctx.addIssue({ code: "custom", path: ["to"], message: "The range is too long (maximum 10 years)" });
      }
    } else if (v.from || v.to) {
      ctx.addIssue({ code: "custom", path: ["range"], message: "from/to are only used with range=custom" });
    }
  });

export const exportQuerySchema = z
  .object({ report: z.enum(REPORTS), format: z.enum(["csv", "pdf"]) })
  .and(reportQuerySchema);

/** The status filter must belong to the report it is used with. */
export function checkStatus(report, status) {
  if (!status) return null;
  const allowed = report === "orders" ? ORDER_STATUSES
    : report === "outstanding" ? ["unpaid", "partially_paid", "paid", "overdue"]
    : report === "shipments" ? SHIPMENT_STATUSES
    : null;
  if (!allowed) return "A status filter does not apply to this report";
  return allowed.includes(status) ? null : `Status must be one of: ${allowed.join(", ")}`;
}
