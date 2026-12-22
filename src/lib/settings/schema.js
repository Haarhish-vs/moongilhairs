// Validation for the settings screens/APIs. Pure module (relative imports only) so it is unit tested.
import { z } from "zod";

export const MAX_LOGO_BYTES = 1024 * 1024; // 1 MB
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

const clean = (max, label) => z.string().trim().max(max, `${label} must be at most ${max} characters`);
const optional = (max, label) => clean(max, label).transform((v) => (v === "" ? null : v)).nullable().optional();

const WEBSITE = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d{2,5})?(\/[^\s]*)?$/i;
const PHONE = /^\+?[0-9][0-9 ()\-.]{4,28}[0-9]$/;

export const businessSchema = z
  .object({
    business_name: clean(200, "Business name").min(1, "Business name is required"),
    address: optional(500, "Address"),
    phone: optional(30, "Phone").refine((v) => v === null || v === undefined || PHONE.test(v), "Enter a valid phone number, e.g. +91 78714 28829"),
    email: optional(255, "Email").refine((v) => v === null || v === undefined || z.string().email().safeParse(v).success, "Enter a valid email address"),
    website: optional(255, "Website").refine((v) => v === null || v === undefined || WEBSITE.test(v), "Enter a valid website, e.g. www.example.com"),
  })
  .strict();

export const PREFIX = /^[A-Za-z][A-Za-z0-9-]{0,9}$/;
export const invoiceSettingsSchema = z
  .object({
    invoice_prefix: clean(10, "Invoice prefix").regex(PREFIX, "Use 1-10 letters, digits or hyphens, starting with a letter"),
    invoice_terms: optional(2000, "Terms and notes"),
    invoice_due_days: z.coerce.number().int("Due days must be a whole number").min(0, "Due days cannot be negative").max(365, "Due days cannot be more than 365").optional(),
    invoice_footer: optional(300, "Footer message"),
  })
  .strict();

/** A short list of IANA zones the business can pick from; each is also verified against the runtime. */
export const TIMEZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Colombo", "Asia/Dhaka", "Asia/Karachi", "Asia/Kathmandu",
  "Europe/London", "Europe/Paris", "Africa/Lagos", "Africa/Nairobi", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Australia/Sydney", "UTC",
];
export const isValidTimezone = (tz) => {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
};
export const preferencesSchema = z
  .object({ business_timezone: z.string().trim().refine((v) => TIMEZONES.includes(v) && isValidTimezone(v), "Choose a time zone from the list") })
  .strict();

/** Strength rules shown to the admin as they type. Returns the list of unmet rules. */
export function passwordProblems(pw, { email = "" } = {}) {
  const out = [];
  if (pw.length < 10) out.push("At least 10 characters");
  if (pw.length > 72) out.push("At most 72 characters");
  if (!/[a-z]/.test(pw)) out.push("A lowercase letter");
  if (!/[A-Z]/.test(pw)) out.push("An uppercase letter");
  if (!/[0-9]/.test(pw)) out.push("A number");
  const local = String(email).split("@")[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) out.push("Must not contain your email name");
  if (/^(.)\1+$/.test(pw) || /^(password|12345678|qwertyuiop)/i.test(pw)) out.push("Must not be a common pattern");
  return out;
}

export const passwordChangeSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password").max(200),
    new_password: z.string().max(200),
    confirm_password: z.string().max(200),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.new_password !== v.confirm_password) ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "The new passwords do not match" });
    if (v.new_password === v.current_password) ctx.addIssue({ code: "custom", path: ["new_password"], message: "The new password must be different from the current one" });
  });

/** Which image type a file really is, from its first bytes (the browser-supplied type is never trusted). */
export function sniffImage(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}
