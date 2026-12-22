import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, fail, route } from "@/lib/api";
import { idSchema } from "@/lib/customers/schema";
import { getBusinessSettings, getInvoice } from "@/lib/invoices/service";
import { generateInvoicePdf } from "@/lib/invoices/pdf";
import { invoicePdfFilename } from "@/lib/invoices/names";
import { readLogo } from "@/lib/settings/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/invoices/[id]/pdf            -> opens inline (Preview)
// GET /api/invoices/[id]/pdf?download=1 -> attachment (Download)
export const GET = route(async (request, ctx) => {
  const supabase = await getAdminSupabase(); // admin session required
  const { id: rawId } = await ctx.params;
  const id = idSchema.safeParse(rawId);
  if (!id.success) throw new ApiError(404, "NOT_FOUND", "Invoice not found");

  const [invoice, business] = await Promise.all([getInvoice(supabase, id.data), getBusinessSettings(supabase)]);
  // New invoices carry a snapshot of the business details/logo/footer taken when they were created, so later
  // settings changes never alter them. Older invoices (no snapshot) use the current settings.
  const snap = await supabase.from("invoices").select("business_snapshot").eq("id", id.data).maybeSingle();
  const snapshot = snap.error ? null : snap.data?.business_snapshot ?? null;
  const merged = snapshot ? { ...business, ...snapshot } : business;
  const logoBytes = await readLogo(supabase, merged?.logo_path).catch(() => null);
  if (logoBytes) merged.logoImage = { base64: logoBytes.toString("base64"), format: "PNG" };
  let pdf;
  try {
    pdf = generateInvoicePdf(invoice, merged);
  } catch {
    return fail(500, "PDF_ERROR", "The PDF could not be generated.");
  }
  const disposition = request.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline";
  return new Response(pdf, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${invoicePdfFilename(invoice.invoiceNumber)}"`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
