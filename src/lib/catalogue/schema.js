import { z } from "zod";

export const MAX_PRICE = 999999.99;

/**
 * USD price: a non-negative number or numeric string with at most 2 decimals.
 * Validated in integer cents so 0.1 + 0.2 style float problems never reach the database.
 */
const price = z
  .preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.union([z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter a valid USD amount with up to 2 decimals"), z.number()], {
      error: "Price is required",
    })
  )
  .transform((v) => (typeof v === "string" ? Number(v) : v))
  .pipe(
    z
      .number({ error: "Price must be a number" })
      .finite("Price must be a number")
      .min(0, "Price cannot be negative")
      .max(MAX_PRICE, `Price must be at most ${MAX_PRICE.toLocaleString("en-US")}`)
      .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "Price can have at most 2 decimal places")
  );

export const priceValue = price;

/** Only the price and the active flag can change. Labels, lengths, units and categories are immutable here. */
export const updatePriceSchema = z
  .object({
    price_usd: price.optional(),
    is_active: z.boolean({ error: "is_active must be true or false" }).optional(),
  })
  .strict()
  .refine((o) => o.price_usd !== undefined || o.is_active !== undefined, { message: "Nothing to update" });

export const pricesQuerySchema = z.object({
  q: z.string().trim().max(50).optional().default(""),
  subtype: z.string().trim().max(100).optional().default(""),
  length: z.string().trim().max(20).optional().default(""),
  status: z.enum(["all", "active", "inactive"]).optional().default("all"),
});
