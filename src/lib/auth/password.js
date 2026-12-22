import "server-only";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { serverEnv } from "@/lib/env";

// Used so a wrong e-mail costs the same time as a wrong password.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 12);

export async function verifyAdminCredentials(email, password) {
  const env = serverEnv();
  const emailOk = email.trim().toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase();
  const passwordOk = await bcrypt.compare(password, emailOk ? env.ADMIN_PASSWORD_HASH : DUMMY_HASH);
  return emailOk && passwordOk;
}
