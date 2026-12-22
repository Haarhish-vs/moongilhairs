import "server-only";
import sharp from "sharp";
import bcrypt from "bcryptjs";
import { ApiError } from "@/lib/api";
import { MAX_LOGO_BYTES, sniffImage } from "./schema.js";
import { saveAdminPassword, clearAdminSecurityCache } from "@/lib/auth/security";
import { verifyCurrentPassword } from "@/lib/auth/password";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const needsSql = (what) => new ApiError(503, "NOT_CONFIGURED", `${what} needs the database update in docs/sql/006_settings.sql. Run it in the Supabase SQL Editor first.`);
export const BUCKET = "branding";
const NEW_COLUMNS = { invoice_due_days: 7, invoice_footer: null, business_timezone: "Asia/Kolkata", logo_path: null };

/** The single business_settings row (id = 1) as the app uses it, plus which optional columns exist yet. */
export async function getSettings(supabase) {
  const { data, error } = await supabase.from("business_settings").select("*").order("id").limit(1).maybeSingle();
  if (error) throw dbError();
  if (!data) throw new ApiError(404, "NOT_FOUND", "Business settings have not been created yet");
  const has = (k) => Object.prototype.hasOwnProperty.call(data, k);
  return {
    id: data.id,
    business: { business_name: data.business_name, address: data.address ?? "", phone: data.phone ?? "", email: data.email ?? "", website: data.website ?? "" },
    invoice: {
      invoice_prefix: data.invoice_prefix, invoice_terms: data.invoice_terms ?? "",
      invoice_due_days: has("invoice_due_days") ? data.invoice_due_days : NEW_COLUMNS.invoice_due_days,
      invoice_footer: has("invoice_footer") ? data.invoice_footer ?? "" : "",
    },
    preferences: { currency: data.default_currency ?? "USD", business_timezone: has("business_timezone") ? data.business_timezone : NEW_COLUMNS.business_timezone },
    logo: { path: has("logo_path") ? data.logo_path : null, version: data.updated_at },
    updatedAt: data.updated_at,
    capabilities: { dueDays: has("invoice_due_days"), footer: has("invoice_footer"), timezone: has("business_timezone"), logo: has("logo_path") },
  };
}

async function update(supabase, id, fields) {
  const { error } = await supabase.from("business_settings").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw dbError();
  return getSettings(supabase);
}

export async function updateBusiness(supabase, input) {
  const cur = await getSettings(supabase);
  return update(supabase, cur.id, { business_name: input.business_name, address: input.address ?? null, phone: input.phone ?? null, email: input.email ?? null, website: input.website ?? null });
}

export async function updateInvoiceSettings(supabase, input) {
  const cur = await getSettings(supabase);
  const fields = { invoice_prefix: input.invoice_prefix, invoice_terms: input.invoice_terms ?? null };
  if (input.invoice_due_days !== undefined) {
    if (!cur.capabilities.dueDays) throw needsSql("The default due-date period");
    fields.invoice_due_days = input.invoice_due_days;
  }
  if (input.invoice_footer !== undefined) {
    if (!cur.capabilities.footer) throw needsSql("The invoice footer message");
    fields.invoice_footer = input.invoice_footer ?? null;
  }
  return update(supabase, cur.id, fields);
}

export async function updatePreferences(supabase, input) {
  const cur = await getSettings(supabase);
  if (!cur.capabilities.timezone) throw needsSql("The business time zone");
  return update(supabase, cur.id, { business_timezone: input.business_timezone });
}

// ------------------------------------------------------------------------------------------------ logo
/** Validates by real file contents, normalises to a PNG that fits a 512x512 square, stores it, then switches to it. */
export async function saveLogo(supabase, file) {
  // The file is checked first (needs no database), so a bad upload is always rejected with a clear reason.
  if (!file || typeof file.arrayBuffer !== "function") throw new ApiError(400, "VALIDATION_ERROR", "Choose an image file to upload", { logo: "Choose an image file" });
  if (file.size > MAX_LOGO_BYTES) throw new ApiError(400, "FILE_TOO_LARGE", "The logo must be 1 MB or smaller", { logo: "The logo must be 1 MB or smaller" });
  if (file.size === 0) throw new ApiError(400, "VALIDATION_ERROR", "The file is empty", { logo: "The file is empty" });
  const raw = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(raw)) throw new ApiError(400, "UNSUPPORTED_TYPE", "Only PNG, JPG and WebP images are allowed", { logo: "Only PNG, JPG and WebP images are allowed" });
  let png;
  try {
    png = await sharp(raw, { limitInputPixels: 40_000_000 }).rotate().resize(512, 512, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png({ compressionLevel: 9 }).toBuffer();
  } catch {
    throw new ApiError(400, "UNSUPPORTED_TYPE", "That image could not be read. Try another file.", { logo: "That image could not be read" });
  }
  const cur = await getSettings(supabase);
  if (!cur.capabilities.logo) throw needsSql("Logo upload");
  const path = `logo-${Date.now()}.png`;
  const up = await supabase.storage.from(BUCKET).upload(path, png, { contentType: "image/png", upsert: false });
  if (up.error) {
    if (/bucket not found/i.test(up.error.message ?? "") || up.error.statusCode === "404" || up.error.status === 404) throw needsSql("Logo upload");
    throw dbError();
  }
  // Only now (file safely stored) does the app switch to it. Earlier logo files are kept: old invoices may still print them.
  try {
    return await update(supabase, cur.id, { logo_path: path });
  } catch (e) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw e;
  }
}

export async function resetLogo(supabase) {
  const cur = await getSettings(supabase);
  if (!cur.capabilities.logo) throw needsSql("Logo upload");
  return update(supabase, cur.id, { logo_path: null });
}

/** Bytes of a stored logo (default: the current one), or null to mean "use the built-in logo". */
export async function readLogo(supabase, path) {
  if (!path || !/^logo-\d+\.png$/.test(path)) return null;
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

// ---------------------------------------------------------------------------------------------- password
export async function changePassword(input) {
  if (!(await verifyCurrentPassword(input.current_password))) {
    throw new ApiError(400, "WRONG_PASSWORD", "The current password is incorrect", { current_password: "The current password is incorrect" });
  }
  const hash = await bcrypt.hash(input.new_password, 12);
  try {
    return await saveAdminPassword(hash);
  } catch (e) {
    if (e.message === "ADMIN_SECURITY_NOT_CONFIGURED") throw needsSql("Changing the password from the app");
    throw dbError();
  } finally {
    clearAdminSecurityCache();
  }
}
