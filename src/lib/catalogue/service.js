import "server-only";
import { ApiError } from "@/lib/api";
import { lengthSortKey } from "./units.js";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const PRICE_COLUMNS = "id, category_id, subtype, length_label, unit, price_usd, is_active, created_at, updated_at";

const toPrice = (r) => ({
  id: r.id,
  categoryId: r.category_id,
  subtype: r.subtype,
  length: r.length_label,
  unit: r.unit,
  priceUsd: Number(r.price_usd),
  isActive: r.is_active,
  updatedAt: r.updated_at,
});

const sortPrices = (rows) =>
  rows.sort((a, b) => a.subtype.localeCompare(b.subtype) || lengthSortKey(a.length) - lengthSortKey(b.length));

// Display order of the business's price lists; unknown slugs sort after these by name.
const CATEGORY_ORDER = ["single-drawn-hair", "raw-double-drawn-hair", "blonde-613-wefted-hair", "blonde-613-bulk-hair", "closure-double-drawn-hair", "frontal-double-drawn-hair", "second-quality-double-drawn-hair"];
export const CATEGORY_ORDER_INDEX = (slug) => orderOf(slug);
const orderOf = (slug) => { const i = CATEGORY_ORDER.indexOf(slug); return i === -1 ? CATEGORY_ORDER.length : i; };

/** Active categories with their active-price count and available subtypes (2 queries). */
export async function listCategories(supabase) {
  const [cats, prices] = await Promise.all([
    supabase.from("hair_categories").select("id, name, slug, description").eq("is_active", true).order("name"),
    supabase.from("hair_prices").select("category_id, subtype, unit").eq("is_active", true),
  ]);
  if (cats.error || prices.error) throw dbError();

  const sorted = [...cats.data].sort((a, b) => orderOf(a.slug) - orderOf(b.slug) || a.name.localeCompare(b.name));
  return sorted.map((c) => {
    const rows = prices.data.filter((p) => p.category_id === c.id);
    return {
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      activePriceCount: rows.length,
      subtypes: [...new Set(rows.map((r) => r.subtype))].sort(),
      units: [...new Set(rows.map((r) => r.unit))],
    };
  });
}

export async function getCategoryPrices(supabase, categoryId, { q, subtype, length, status }) {
  const [cat, prices] = await Promise.all([
    supabase.from("hair_categories").select("id, name, slug, description").eq("id", categoryId).eq("is_active", true).maybeSingle(),
    supabase.from("hair_prices").select(PRICE_COLUMNS).eq("category_id", categoryId),
  ]);
  if (cat.error || prices.error) throw dbError();
  if (!cat.data) throw new ApiError(404, "NOT_FOUND", "Category not found");

  const all = sortPrices(prices.data.map(toPrice));
  const term = q.toLowerCase();
  const filtered = all.filter((p) => {
    if (subtype && p.subtype !== subtype) return false;
    if (length && p.length !== length) return false;
    if (status === "active" && !p.isActive) return false;
    if (status === "inactive" && p.isActive) return false;
    if (term) {
      const hay = [p.subtype, p.length, String(p.priceUsd), p.priceUsd.toFixed(2)].join(" ").toLowerCase();
      if (!hay.includes(term.replace(/^\$/, ""))) return false;
    }
    return true;
  });

  return {
    category: cat.data,
    prices: filtered,
    total: all.length,
    facets: {
      subtypes: [...new Set(all.map((p) => p.subtype))],
      lengths: [...new Set(all.map((p) => p.length))].sort((a, b) => lengthSortKey(a) - lengthSortKey(b)),
    },
  };
}

/** Updates only price_usd / is_active. Returns { previous, price, changed }. */
export async function updatePrice(supabase, id, input) {
  const { data: current, error } = await supabase.from("hair_prices").select(PRICE_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw dbError();
  if (!current) throw new ApiError(404, "NOT_FOUND", "Price not found");

  const patch = {};
  if (input.price_usd !== undefined && Math.round(Number(current.price_usd) * 100) !== Math.round(input.price_usd * 100)) patch.price_usd = input.price_usd;
  if (input.is_active !== undefined && input.is_active !== current.is_active) patch.is_active = input.is_active;

  if (Object.keys(patch).length === 0) {
    return { previous: toPrice(current), price: toPrice(current), changed: false };
  }

  const { data: updated, error: updateError } = await supabase
    .from("hair_prices")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(PRICE_COLUMNS)
    .maybeSingle();
  if (updateError) throw dbError();
  if (!updated) throw new ApiError(404, "NOT_FOUND", "Price not found");
  return { previous: toPrice(current), price: toPrice(updated), changed: true };
}
