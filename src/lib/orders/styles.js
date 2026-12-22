// Style (subtype) options for the order item selector, derived ONLY from the catalogue entries passed in.
//
// Texture-based categories (those whose catalogue subtype labels name Straight / Wavy / Curly) show three
// options: Straight, Wavy, Curly. An option is offered only when a catalogue subtype label names that texture,
// and it uses THAT catalogue entry's price (e.g. "Curly (Wavy & Curly)" serves both Wavy and Curly; no price
// is invented or copied). The combined label itself is never shown as an option.
// Other categories (Standard, 4x4 Closure, HD Frontal, ...) show their catalogue subtypes unchanged.
export const TEXTURES = ["Straight", "Wavy", "Curly"];

const names = (label, word) => new RegExp(`\\b${word}\\b`, "i").test(label);
export const isTextureSubtype = (subtype) => TEXTURES.some((t) => names(subtype, t));

/** Whether a category's subtypes are texture labels (judged on ALL its entries, whatever the unit). */
export const isTextureCategory = (categoryPrices) => categoryPrices.some((p) => isTextureSubtype(p.subtype));

/** Style options offered for a category + unit. entries: [{ subtype, unit }]. */
export function styleOptions(categoryPrices, unit) {
  const forUnit = categoryPrices.filter((p) => p.unit === unit);
  if (!isTextureCategory(categoryPrices)) return [...new Set(forUnit.map((p) => p.subtype))];
  return TEXTURES.filter((t) => forUnit.some((p) => names(p.subtype, t)));
}

/** Units that exist for a category, in a fixed display order. */
const UNIT_ORDER = ["kg", "bundle", "piece", "100g_piece"];
export function unitOptions(categoryPrices) {
  const set = new Set(categoryPrices.map((p) => p.unit));
  return [...UNIT_ORDER.filter((u) => set.has(u)), ...[...set].filter((u) => !UNIT_ORDER.includes(u))];
}

/** Lengths available for category + unit + style. */
export function lengthOptions(categoryPrices, unit, style) {
  const texture = isTextureCategory(categoryPrices);
  const match = (p) => p.unit === unit && (texture ? names(p.subtype, style) : p.subtype === style);
  return [...new Set(categoryPrices.filter(match).map((p) => p.length))];
}

/**
 * The single catalogue entry for category + unit + style + length, or null.
 * Returns { error } when nothing matches or when more than one entry would (never guesses).
 */
export function resolveEntry(categoryPrices, { unit, style, length }) {
  const texture = isTextureCategory(categoryPrices);
  const found = categoryPrices.filter(
    (p) => p.unit === unit && p.length === length && (texture ? names(p.subtype, style) : p.subtype === style)
  );
  if (found.length === 1) return { entry: found[0] };
  return { error: found.length === 0 ? "none" : "ambiguous" };
}
