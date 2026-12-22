// Unit codes stored in hair_prices.unit -> labels shown to the admin. Units are never editable.
export const UNIT_LABELS = {
  "100g_piece": "Per 100g piece",
  kg: "Per kg",
  bundle: "Per bundle",
  piece: "Per piece",
};

export const unitLabel = (unit) => UNIT_LABELS[unit] ?? unit;

/** Sort key for length labels such as "10" or "15-18" (by the first number). */
export const lengthSortKey = (label) => parseFloat(String(label).match(/\d+(\.\d+)?/)?.[0] ?? "0");
