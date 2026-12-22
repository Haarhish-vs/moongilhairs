import { z } from "zod";

// Limits mirror the customers table column sizes (name 150, phone 30, email 255, country 100).
const LIMITS = { name: 150, phone: 30, email: 255, country: 100, address: 1000, notes: 4000 };

const required = (label, max) =>
  z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`);

// Optional text: "" / whitespace becomes null, undefined stays undefined (= "not provided").
const optional = (inner) =>
  z.preprocess((v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v), inner.nullable().optional());

// International-friendly: optional leading +, digits and common separators, 6–15 digits (E.164 max).
export const PHONE_MESSAGE = "Enter a valid phone number (digits, spaces, + ( ) - . allowed; 6–15 digits)";
const phone = required("Phone number", LIMITS.phone).refine((v) => {
  if (!/^\+?[0-9\s().-]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "").length;
  return digits >= 6 && digits <= 15;
}, PHONE_MESSAGE);

const fields = {
  name: required("Customer name", LIMITS.name),
  phone,
  email: optional(z.string().max(LIMITS.email, `Email must be at most ${LIMITS.email} characters`).pipe(z.email("Enter a valid email address"))),
  address: optional(z.string().max(LIMITS.address, `Address must be at most ${LIMITS.address} characters`)),
  country: optional(z.string().max(LIMITS.country, `Country must be at most ${LIMITS.country} characters`)),
  notes: optional(z.string().max(LIMITS.notes, `Notes must be at most ${LIMITS.notes} characters`)),
};

export const createCustomerSchema = z.object(fields).strict();

/** PATCH: only supplied fields change. Name/phone can never be blanked. */
export const updateCustomerSchema = z
  .object({
    name: fields.name.optional(),
    phone: fields.phone.optional(),
    email: fields.email,
    address: fields.address,
    country: fields.country,
    notes: fields.notes,
  })
  .strict()
  .refine((o) => Object.values(o).some((v) => v !== undefined), { message: "No fields to update" });

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const idSchema = z.string().uuid();

/** zod issues -> { field: "first message" } */
export function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ?? "_form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
