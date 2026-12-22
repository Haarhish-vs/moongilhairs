import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { createCustomerSchema, listQuerySchema, fieldErrors } from "@/lib/customers/schema";
import { createCustomer, listCustomers } from "@/lib/customers/service";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase(); // verifies the admin session first
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const parsed = listQuerySchema.safeParse(params);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid query", fieldErrors(parsed.error));
  return ok(await listCustomers(supabase, parsed.data));
});

// Idempotency: the form sends one Idempotency-Key per submission attempt. A repeated or
// concurrent request with the same key returns the first result instead of inserting again.
// (In-memory, per server instance; the UI also disables the button while saving.)
const results = (globalThis.__customerIdempotency ??= new Map());
const TTL_MS = 10 * 60 * 1000;

export const POST = route(async (request) => {
  const supabase = await getAdminSupabase();

  const body = await request.json().catch(() => null);
  const parsed = createCustomerSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));

  const key = request.headers.get("idempotency-key");
  const validKey = key && /^[A-Za-z0-9-]{16,64}$/.test(key) ? key : null;

  const now = Date.now();
  for (const [k, v] of results) if (now - v.at > TTL_MS) results.delete(k);

  let entry = validKey ? results.get(validKey) : null;
  if (!entry) {
    const promise = createCustomer(supabase, parsed.data);
    entry = { at: now, promise };
    if (validKey) results.set(validKey, entry);
    promise.catch(() => results.delete(validKey)); // failures may be retried with the same key
  }
  const customer = await entry.promise;

  revalidatePath("/customers");
  revalidatePath("/dashboard");
  return ok(customer, 201);
});
