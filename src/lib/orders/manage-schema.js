import { z } from "zod";
import { ORDER_STATUSES } from "./status.js";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the YYYY-MM-DD format");

export const orderListQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional().default(""),
    status: z.enum(ORDER_STATUSES).optional(),
    from: ymd.optional(),
    to: ymd.optional(),
    sort: z.enum(["newest", "oldest"]).optional().default("newest"),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: "The start date must not be after the end date", path: ["from"] });

export const updateOrderSchema = z
  .object({
    notes: z.preprocess(
      (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
      z.string().max(2000, "Notes must be at most 2000 characters").nullable().optional()
    ),
    customer_id: z.string().uuid("Select a customer").optional(),
    confirm: z.boolean().optional(),
  })
  .strict()
  .refine((o) => o.notes !== undefined || o.customer_id !== undefined, { message: "No fields to update" });

export const updateStatusSchema = z
  .object({ status: z.enum(ORDER_STATUSES, { error: "Invalid order status" }), confirm: z.boolean().optional() })
  .strict();
