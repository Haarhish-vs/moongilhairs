import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { idSchema, fieldErrors } from "@/lib/customers/schema";
import { updateInvoiceSchema } from "@/lib/invoices/schema";
import { getInvoice, updateInvoice } from "@/lib/invoices/service";

export const dynamic = "force-dynamic";

async function parseId(ctx) {
  const { id } = await ctx.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "Invoice not found"); // malformed id == not found
  return parsed.data;
}

export const GET = route(async (_request, ctx) => {
  const supabase = await getAdminSupabase();
  return ok(await getInvoice(supabase, await parseId(ctx)));
});

export const PATCH = route(async (request, ctx) => {
  const supabase = await getAdminSupabase();
  const id = await parseId(ctx);
  const body = await request.json().catch(() => null);
  const parsed = updateInvoiceSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fieldErrors(parsed.error));
  await updateInvoice(supabase, id, parsed.data);
  revalidatePath("/invoices");
  return ok(await getInvoice(supabase, id));
});
