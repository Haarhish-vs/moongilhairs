import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { createOrderSchema } from "@/lib/orders/schema";
import { orderListQuerySchema } from "@/lib/orders/manage-schema";
import { createOrder } from "@/lib/orders/service";
import { listOrders } from "@/lib/orders/manage-service";
import { once, readKey } from "@/lib/idempotency";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const params = Object.fromEntries(request.nextUrl.searchParams);
  for (const k of Object.keys(params)) if (params[k] === "") delete params[k];
  const parsed = orderListQuerySchema.safeParse(params);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid filters", fieldErrors(parsed.error));
  return ok(await listOrders(supabase, parsed.data));
});

export const POST = route(async (request) => {
  const supabase = await getAdminSupabase(); // verifies the admin session first

  const body = await request.json().catch(() => null);
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));

  const result = await once("order", readKey(request), () => createOrder(supabase, parsed.data));
  revalidatePath("/dashboard");
  revalidatePath("/orders");
  return ok(result, 201);
});
