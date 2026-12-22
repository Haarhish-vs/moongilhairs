// Creates .env.local (values can be passed as environment variables; otherwise left blank for you to fill)
// and generates the session secret.
// Never overwrites values that already exist. Prints key names only.
import crypto from "node:crypto";
import { setEnvValue } from "./env-file.mjs";

const defaults = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  ADMIN_EMAIL: process.env.ADMIN_EMAIL ?? "",
  ADMIN_PASSWORD_HASH: "",
  ADMIN_SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
  NEXT_PUBLIC_WHATSAPP_NUMBER: "",
  NEXT_PUBLIC_SITE_NAME: "Moongil Hair Enterprises",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  INVOICE_CURRENCY: "USD",
};
for (const [k, v] of Object.entries(defaults)) {
  console.log(`${k}: ${setEnvValue(k, v) ? "set" : "kept existing"}`);
}
