"use client";

import { Loader2 } from "lucide-react";
import { formatUSD } from "@/lib/format";
import { centsToDollars } from "@/lib/orders/money";
import { card, btnPrimary } from "@/components/customers/ui";
import { selectClass } from "./PriceSelector";

function Row({ label, value, strong }) {
  return (
    <div className={`flex items-center justify-between py-1.5 ${strong ? "text-lg font-semibold text-ink" : "text-sm text-ink/80"}`}>
      <span>{label}</span>
      <span>{formatUSD(centsToDollars(value))}</span>
    </div>
  );
}

/** Live totals, shipping and optional initial payment (all USD). */
export default function OrderSummary({ totals, itemCount, shipping, setShipping, paid, setPaid, method, setMethod, errors, saving, onSave, disabled }) {
  return (
    <aside className={`${card} p-4 lg:sticky lg:top-20`}>
      <h3 className="text-xl font-semibold text-gold-deep">Order Summary</h3>
      <p className="text-xs text-muted">{itemCount} {itemCount === 1 ? "item" : "items"} · USD</p>

      <div className="mt-2 divide-y divide-line">
        <Row label="Subtotal" value={totals.subtotal} />
        <div className="py-2">
          <label htmlFor="shipping" className="mb-1 block text-xs font-medium text-muted">Shipping (USD)</label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
            <input id="shipping" inputMode="decimal" value={shipping} onChange={(e) => setShipping(e.target.value)} placeholder="0.00" className={`${selectClass} pl-7`} aria-invalid={!!errors.shipping} />
          </div>
          {errors.shipping && <p role="alert" className="mt-1 text-sm text-red-700">{errors.shipping}</p>}
        </div>
        <Row label="Order Total" value={totals.total} strong />
        <div className="py-2">
          <label htmlFor="paid" className="mb-1 block text-xs font-medium text-muted">Initial payment received (optional, USD)</label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
            <input id="paid" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0.00" className={`${selectClass} pl-7`} aria-invalid={!!errors.paid} />
          </div>
          {errors.paid && <p role="alert" className="mt-1 text-sm text-red-700">{errors.paid}</p>}
          {paid.trim() !== "" && !errors.paid && (
            <input aria-label="Payment method (optional)" value={method} onChange={(e) => setMethod(e.target.value)} maxLength={50} placeholder="Payment method (optional)" className={`${selectClass} mt-2`} />
          )}
        </div>
        <Row label="Amount paid" value={totals.paid} />
        <Row label="Balance due" value={totals.balance} strong />
      </div>

      {errors.form && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{errors.form}</p>}

      <button type="button" onClick={onSave} disabled={saving || disabled} className={`${btnPrimary} mt-4 w-full`}>
        {saving && <Loader2 size={16} className="animate-spin" />}
        {saving ? "Saving order…" : "Save Order"}
      </button>
      <p className="mt-2 text-center text-xs text-muted">Prices are re-checked against the live catalogue when you save.</p>
    </aside>
  );
}
