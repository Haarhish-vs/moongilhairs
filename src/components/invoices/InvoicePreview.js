"use client";

import { formatUSD } from "@/lib/format";
import { unitLabel } from "@/lib/catalogue/units";
import { card } from "@/components/customers/ui";

const qty = (n) => String(Number(n));

/** The saved order items on the invoice, with the unit prices saved when the order was placed. */
export default function InvoicePreview({ items }) {
  return (
    <section className={`${card} p-4`}>
      <h3 className="text-xl font-semibold text-gold-deep">Items</h3>
      <ul className="mt-2 divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="py-3">
            <p className="font-medium text-ink">{i.category} - {i.style} {i.length}&quot;</p>
            <p className="text-sm text-muted">{unitLabel(i.unit)}</p>
            <div className="mt-1 flex items-center justify-between text-sm">
              <span className="text-ink/80">{qty(i.quantity)} × {formatUSD(i.unitPrice)}</span>
              <span className="font-semibold text-ink">{formatUSD(i.lineTotal)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
