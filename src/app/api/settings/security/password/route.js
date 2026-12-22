import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/auth/guard";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { passwordChangeSchema, passwordProblems } from "@/lib/settings/schema";
import { changePassword } from "@/lib/settings/service";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { checkLimit, recordFailure, clearFailures } from "@/lib/auth/rate-limit";

export const dynamic = "force-dynamic";

// The password and its hash are never returned, logged or stored in plain text. On success every OTHER session is
// signed out (sessions_valid_after) and this browser gets a fresh session so the admin stays signed in.
export const PATCH = route(async (request) => {
  const session = await requireAdmin();
  const email = String(session.sub ?? "");
  const key = `pwchange:${email.toLowerCase()}`;
  const lim = checkLimit(key);
  if (lim.limited) throw new ApiError(429, "RATE_LIMITED", "Too many attempts. Try again later.");

  const parsed = passwordChangeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));
  const problems = passwordProblems(parsed.data.new_password, { email });
  if (problems.length) throw new ApiError(400, "WEAK_PASSWORD", "The new password is not strong enough", { new_password: `Needs: ${problems.join(", ").toLowerCase()}` });

  try {
    await changePassword(parsed.data);
  } catch (e) {
    if (e instanceof ApiError && e.code === "WRONG_PASSWORD") recordFailure(key);
    throw e;
  }
  clearFailures(key);
  (await cookies()).set(SESSION_COOKIE, await createSessionToken(email), sessionCookieOptions);
  return ok({ changed: true });
});
