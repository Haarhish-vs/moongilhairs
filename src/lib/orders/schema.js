import { z } from "zod";

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 2000 && y <= 2100;
  }, "Enter a valid date");

const textOrNull = (max, label) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
    z.string().max(max, `${label} must be at most ${max} characters`).nullable().optional()
  );

// Amounts/quantities are kept as text-or-number here and parsed exactly in lib/orders/money.js,
// because quantity rules depend on the unit of the price entry found in the database.
const decimalInput = z.union([z.string().max(20), z.number()]);

export const createOrderSchema = z
  .object({
    customer_id: z.string().uuid("Select a customer"),
    order_date: ymd.optional(),
    notes: textOrNull(2000, "Notes"),
    shipping_usd: decimalInput.optional(),
    initial_payment: z
      .object({
        amount_usd: decimalInput,
        method: textOrNull(50, "Payment method"),
      })
      .strict()
      .nullable()
      .optional(),
    items: z
      .array(
        z
          .object({
            category_id: z.string().uuid("Select a category"),
            unit: z.enum(["kg", "bundle", "piece", "100g_piece"], { error: "Select a unit" }),
            style: z.string().trim().min(1, "Select a style").max(100),
            length: z.string().trim().min(1, "Select a length").max(30),
            quantity: decimalInput,
          })
          .strict()
      )
      .min(1, "Add at least one hair item")
      .max(50, "An order can have at most 50 items"),
  })
  .strict();
