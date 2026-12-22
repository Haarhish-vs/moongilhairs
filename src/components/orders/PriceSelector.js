"use client";

import { unitLabel, lengthSortKey } from "@/lib/catalogue/units";
import { formatUSD } from "@/lib/format";
import { resolveEntry as resolveCatalogue, styleOptions, unitOptions, lengthOptions } from "@/lib/orders/styles";

export const selectClass =
  "w-full rounded-xl border border-line bg-ivory px-3 py-2.5 text-base text-ink outline-none focus:border-gold-deep disabled:bg-cream disabled:text-muted";

const categoryPrices = (options, categoryId) => options.find((c) => c.id === categoryId)?.prices ?? [];

/** The one active catalogue entry for the item's selection, or null while incomplete / unavailable. */
export function resolveEntry(options, item) {
  if (!item.categoryId || !item.unit || !item.style || !item.length) return null;
  return resolveCatalogue(categoryPrices(options, item.categoryId), item).entry ?? null;
}

/**
 * Category -> Unit -> Style -> Length -> Price. Every list is derived from the active catalogue passed in
 * `options`, so only combinations that exist can be chosen, and the price is the catalogue price.
 */
export default function PriceSelector({ options, item, onChange }) {
  const prices = categoryPrices(options, item.categoryId);
  const units = unitOptions(prices);
  const styles = item.unit ? styleOptions(prices, item.unit) : [];
  const lengths = item.unit && item.style
    ? lengthOptions(prices, item.unit, item.style).sort((a, b) => lengthSortKey(a) - lengthSortKey(b))
    : [];
  const entry = resolveEntry(options, item);

  const pickCategory = (categoryId) => {
    const u = unitOptions(categoryPrices(options, categoryId));
    onChange({ categoryId, unit: u.length === 1 ? u[0] : "", style: "", length: "", qty: "" }); // single unit: preselect; a new product needs a fresh quantity
  };

  const label = "mb-1 block text-xs font-medium text-muted";
  return (
    <div className="space-y-3">
      <div>
        <label className={label}>Hair category</label>
        <select aria-label="Hair category" className={selectClass} value={item.categoryId} onChange={(e) => pickCategory(e.target.value)}>
          <option value="">Select category</option>
          {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <div>
        <label className={label}>Pricing unit</label>
        <select aria-label="Pricing unit" className={selectClass} value={item.unit} disabled={!item.categoryId} onChange={(e) => onChange({ unit: e.target.value, style: "", length: "", qty: "" })}>
          <option value="">Select unit</option>
          {units.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label}>Style</label>
          <select aria-label="Style" className={selectClass} value={item.style} disabled={!item.unit} onChange={(e) => onChange({ style: e.target.value, length: "" })}>
            <option value="">Select style</option>
            {styles.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className={label}>Length</label>
          <select aria-label="Length" className={selectClass} value={item.length} disabled={!item.style} onChange={(e) => onChange({ length: e.target.value })}>
            <option value="">Select length</option>
            {lengths.map((l) => <option key={l} value={l}>{l}&quot;</option>)}
          </select>
        </div>
      </div>

      {entry ? (
        <div className="flex items-center justify-between rounded-xl bg-cream px-3 py-2.5 text-sm">
          <span className="text-muted">{unitLabel(entry.unit)}</span>
          <span className="text-lg font-semibold text-gold-deep">{formatUSD(entry.priceUsd)}</span>
        </div>
      ) : item.unit && styles.length === 0 ? (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">No active price exists for this category and unit.</p>
      ) : null}
    </div>
  );
}
