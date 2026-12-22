/** The style the admin picked (e.g. Wavy) sits in the middle of item_description: `Category - Style - 16"`. */
export function itemStyle(description, subtype) {
  const parts = String(description ?? "").split(" - ");
  return parts.length >= 3 ? parts.slice(1, -1).join(" - ") : subtype;
}
