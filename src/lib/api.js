import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError, isSameOrigin } from "@/lib/auth/guard";
import { fieldErrors } from "@/lib/customers/schema";

export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const ok = (data, status = 200) => NextResponse.json({ ok: true, data }, { status, headers: { "Cache-Control": "no-store" } });

export const fail = (status, code, message, fields) =>
  NextResponse.json({ ok: false, error: { code, message, ...(fields ? { fields } : {}) } }, { status, headers: { "Cache-Control": "no-store" } });

/** Wraps a route handler: CSRF check for writes, auth/validation/db errors -> consistent safe JSON. */
export function route(handler) {
  return async (request, ctx) => {
    try {
      if (request.method !== "GET" && !isSameOrigin(request)) throw new ApiError(403, "FORBIDDEN", "Forbidden");
      return await handler(request, ctx);
    } catch (e) {
      if (e instanceof AuthError) return fail(401, "UNAUTHORIZED", "Unauthorized");
      if (e instanceof ApiError) return fail(e.status, e.code, e.message, e.fields);
      if (e instanceof ZodError) return fail(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(e));
      console.error("[api] unexpected error:", e?.code ?? e?.name ?? "unknown"); // no details/values logged
      return fail(500, "SERVER_ERROR", "Something went wrong. Please try again.");
    }
  };
}
