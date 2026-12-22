import { z } from "zod";
import { idSchema } from "../customers/schema.js";
import { parseMoneyCents } from "../orders/money.js";
import { DEFAULT_TIMEZONE, todayInTimezone } from "../dashboard/dates.js";

// payments.payment_method is free text (varchar 50, no constraint), so these are suggestions, not an enum.
export const PAYMENT_METHODS = ["Cash", "Bank Transfer", "UPI", "Other"];
export const NO_METHOD = "__none";

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the YYYY-MM-DD format")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, "Enter a valid date");

const optionalText = (max, label) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? undefined : v.trim()) : v),
    z.string().max(max, `${label} must be at most ${max} characters`).optional()
  );

export const paymentListQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional().default(""),
    method: z.string().trim().min(1).max(50).optional(),
    from: ymd.optional(),
    to: ymd.optional(),
    sort: z.enum(["newest", "oldest"]).optional().default("newest"),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: "The start date must not be after the end date", path: ["from"] });

export const invoicePickerQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  id: idSchema.optional(),
});

/** The client sends only WHAT was paid. Totals, balances and statuses are always computed on the server. */
export const recordPaymentSchema = z
  .object({
    invoice_id: idSchema,
    amount: z
      .union([z.string(), z.number()])
      .refine((v) => parseMoneyCents(v) !== null, "Enter a valid USD amount (up to 2 decimals)")
      .refine((v) => (parseMoneyCents(v) ?? 0) > 0, "The amount must be greater than $0.00")
      .transform((v) => parseMoneyCents(v)),
    payment_date: ymd.refine(
      (s) => s <= todayInTimezone(new Date(), process.env.BUSINESS_TIMEZONE || DEFAULT_TIMEZONE),
      "The payment date can’t be in the future"
    ),
    payment_method: optionalText(50, "Payment method"),
    transaction_reference: optionalText(150, "Transaction reference"),
    notes: optionalText(1000, "Notes"),
  })
  .strict();
