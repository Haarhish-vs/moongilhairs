import { z } from "zod";

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the YYYY-MM-DD format")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, "Enter a valid date");

// "cancelled" is a separate view, not a status filter on the main list.
export const INVOICE_STATUS_FILTERS = ["paid", "partially_paid", "unpaid"];

export const invoiceListQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional().default(""),
    status: z.enum(INVOICE_STATUS_FILTERS).optional(),
    view: z.enum(["active", "cancelled"]).optional().default("active"),
    from: ymd.optional(),
    to: ymd.optional(),
    sort: z.enum(["newest", "oldest"]).optional().default("newest"),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: "The start date must not be after the end date", path: ["from"] })
  .refine((v) => !(v.view === "cancelled" && v.status), { message: "Status filters apply to active invoices only", path: ["status"] });

// Only non-financial fields may be edited. Amounts, paid, balance, status, number, dates of issue and the
// order link are never writable here.
export const updateInvoiceSchema = z
  .object({
    due_date: ymd.optional(),
    terms_and_notes: z.preprocess(
      (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
      z.string().max(2000, "Terms must be at most 2000 characters").nullable().optional()
    ),
  })
  .strict()
  .refine((o) => o.due_date !== undefined || o.terms_and_notes !== undefined, { message: "No fields to update" });
