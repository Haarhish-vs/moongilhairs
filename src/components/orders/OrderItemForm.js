"use client";

import { Trash2 } from "lucide-react";
import { formatUSD } from "@/lib/format";
import { unitLabel } from "@/lib/catalogue/units";
import { parseQuantity, lineTotalCents, centsToDollars } from "@/lib/orders/money";
import { card } from "@/components/customers/ui";
import PriceSelector, { resolveEntry, selectClass } from "./PriceSelector";

/** One hair item: selection -> automatic unit price -> quantity -> automatic line total. */
export default function OrderItemForm({ index, item, options, error, canRemove, onChange, onRemove }) {
  const entry = resolveEntry(options, item);
  const wholeOnly = entry && entry.unit !== "kg";
  const q = entry && item.qty !== "" ? parseQuantity(entry.unit, item.qty) : null;
  const line = entry && q?.milli ? lineTotalCents(q.milli, Math.round(entry.priceUsd * 100)) : null;
  const qtyError = error?.quantity ?? (q?.error && item.qty !== "" ? q.error : "");

  return (
    <li className={`${card} p-4`}>
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-lg font-semibold text-gold-deep">Item {index + 1}</h4>
        {canRemove && (
          <button type="button" onClick={onRemove} aria-label={`Remove item ${index + 1}`} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-red-700">
            <Trash2 size={16} />Remove
          </button>
        )}
      </div>

      <PriceSelector options={options} item={item} onChange={onChange} />
      {error?.item && <p role="alert" className="mt-2 text-sm text-red-700">{error.item}</p>}

      <div className="mt-3 grid grid-cols-2 items-end gap-3">
        <div>
          <label htmlFor={`qty-${item.key}`} className="mb-1 block text-xs font-medium text-muted">
            Quantity{entry ? ` (${unitLabel(entry.unit).replace("Per ", "")})` : ""}
          </label>
          <input
            id={`qty-${item.key}`}
            inputMode={wholeOnly || !entry ? "numeric" : "decimal"}
            value={item.qty}
            disabled={!entry}
            onChange={(e) => onChange({ qty: e.target.value })}
            placeholder={entry ? (wholeOnly ? "e.g. 2" : "e.g. 2.5") : "Select a price first"}
            className={selectClass}
            aria-invalid={!!qtyError}
          />
          {entry && <p className="mt-1 text-xs text-muted">{wholeOnly ? "Whole numbers only" : "Up to 3 decimals"}</p>}
        </div>
        <div className="text-right">
          <p className="text-xs text-muted">Line total</p>
          <p className="text-xl font-semibold text-ink">{line === null ? "—" : formatUSD(centsToDollars(line))}</p>
        </div>
      </div>
      {qtyError && <p role="alert" className="mt-1 text-sm text-red-700">{qtyError}</p>}
    </li>
  );
}
