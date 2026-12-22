// Reusable price lookup for Feature 05 (orders). Dependency-free on purpose: pass in the client
// from getAdminSupabase() so the admin-session guard has already run.
//
//   const supabase = await getAdminSupabase();
//   const price = await findActivePrice(supabase, { categoryId, subtype, length, unit });
//   // -> { id, categoryId, subtype, length, unit, priceUsd } or null
//
// Only an exact match on category + subtype + length + unit counts, and both the price entry and
// its category must be active. Orders must snapshot `priceUsd` into order_items.unit_price_usd, so
// later price edits never alter existing orders or invoices.

const COLUMNS = "id, category_id, subtype, length_label, unit, price_usd, is_active, hair_categories!inner(id, slug, is_active)";

export class AmbiguousPriceError extends Error {
  constructor() {
    super("More than one active price matches");
    this.name = "AmbiguousPriceError";
  }
}

/**
 * @param supabase  server-side client
 * @param criteria  { categoryId | categorySlug, subtype, length, unit }
 * @returns active exact match or null (never an inactive entry)
 */
export async function findActivePrice(supabase, { categoryId, categorySlug, subtype, length, unit }) {
  if ((!categoryId && !categorySlug) || !subtype || length === undefined || length === null || !unit) return null;

  let query = supabase
    .from("hair_prices")
    .select(COLUMNS)
    .eq("subtype", subtype)
    .eq("length_label", String(length))
    .eq("unit", unit)
    .eq("is_active", true)
    .eq("hair_categories.is_active", true);
  query = categoryId ? query.eq("category_id", categoryId) : query.eq("hair_categories.slug", categorySlug);

  const { data, error } = await query.limit(2);
  if (error) throw new Error("Price lookup failed");
  if (!data || data.length === 0) return null;
  if (data.length > 1) throw new AmbiguousPriceError();

  const r = data[0];
  return {
    id: r.id,
    categoryId: r.category_id,
    subtype: r.subtype,
    length: r.length_label,
    unit: r.unit,
    priceUsd: Number(r.price_usd),
  };
}
