import "server-only";
import { z } from "zod";

// Hosting dashboards (Vercel etc.) take values exactly as typed, but .env.local files need `$` escaped as `\$`
// (Next.js variable expansion). A hash copied from .env.local therefore arrives as "\$2b\$12\$..." — undo that.
const hash = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().replace(/^["']|["']$/g, "").replace(/\\\$/g, "$") : v),
  z.string().startsWith("$2", "must be a bcrypt hash starting with $2")
);

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().trim().url(),
  SUPABASE_SECRET_KEY: z.string().trim().min(20),
  ADMIN_EMAIL: z.string().trim().email(),
  ADMIN_PASSWORD_HASH: hash,
  ADMIN_SESSION_SECRET: z.string().trim().min(32),
});

let cached;
/**
 * Validated server-only env. On failure the error names ONLY the invalid/missing variable names (never values) in
 * `error.keys`, so a mis-configured deployment can be fixed without exposing anything.
 */
export function serverEnv() {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
    const e = new Error(`Invalid or missing environment variables: ${keys.join(", ")}`);
    e.keys = keys;
    throw e;
  }
  cached = parsed.data;
  return cached;
}
