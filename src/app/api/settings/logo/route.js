import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/server";
import { ApiError, ok, route } from "@/lib/api";
import { getSettings, readLogo, resetLogo, saveLogo } from "@/lib/settings/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const shape = (s) => ({ logo: s.logo, updatedAt: s.updatedAt });

// The logo bucket is private: the image is served only through this admin-protected route.
export const GET = route(async () => {
  const supabase = await getAdminSupabase();
  const s = await getSettings(supabase);
  const bytes = await readLogo(supabase, s.logo.path);
  if (!bytes) throw new ApiError(404, "NOT_FOUND", "No custom logo is set");
  return new Response(bytes, { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
});

export const POST = route(async (request) => {
  const supabase = await getAdminSupabase();
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("multipart/form-data")) throw new ApiError(400, "VALIDATION_ERROR", "Upload the logo as a form file", { logo: "Choose an image file" });
  const form = await request.formData().catch(() => null);
  const s = await saveLogo(supabase, form?.get("logo"));
  for (const p of ["/settings", "/invoices"]) revalidatePath(p);
  return ok(shape(s), 201);
});

// Go back to the built-in logo. Uploaded files stay in storage (old invoices may still use them).
export const DELETE = route(async () => {
  const s = await resetLogo(await getAdminSupabase());
  revalidatePath("/settings");
  return ok(shape(s));
});
