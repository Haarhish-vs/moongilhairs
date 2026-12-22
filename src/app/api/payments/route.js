import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { paymentListQuerySchema, recordPaymentSchema } from "@/lib/payments/schema";
import { listPayments, recordPayment } from "@/lib/payments/service";
import { once, readKey } from "@/lib/idempotency";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  for (const k of Object.keys(params)) if (params[k] === "") delete params[k];
  const parsed = paymentListQuerySchema.safeParse(params);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid filters", fieldErrors(parsed.error));
  return ok(await listPayments(supabase, parsed.data));
});

export const POST = route(async (request) => {
  const supabase = await getAdminSupabase(); // verifies the admin session first
  const body = await request.json().catch(() => null);
  const parsed = recordPaymentSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));

  const result = await once("payment", readKey(request), () => recordPayment(supabase, parsed.data));
  for (const p of ["/dashboard", "/payments", "/invoices", "/orders"]) revalidatePath(p);
  return ok(result, 201);
});
