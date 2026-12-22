import "server-only";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { serverEnv } from "@/lib/env";
import { loadAdminSecurity } from "./security";

// Used so a wrong e-mail costs the same time as a wrong password.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 12);

/** The hash that is currently valid: the one saved by "Change password" if there is one, else ADMIN_PASSWORD_HASH. */
export async function currentPasswordHash() {
  const sec = await loadAdminSecurity();
  return sec?.hash ?? serverEnv().ADMIN_PASSWORD_HASH;
}

export async function verifyAdminCredentials(email, password) {
  const env = serverEnv();
  const emailOk = email.trim().toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase();
  const hash = emailOk ? await currentPasswordHash() : DUMMY_HASH;
  const passwordOk = await bcrypt.compare(password, hash);
  return emailOk && passwordOk;
}

export async function verifyCurrentPassword(password) {
  return bcrypt.compare(password, await currentPasswordHash());
}
