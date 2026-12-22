"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { formatUSD } from "@/lib/format";
import { priceValue } from "@/lib/catalogue/schema";
import { unitLabel } from "@/lib/catalogue/units";
import { apiFetch, ApiRequestError } from "@/lib/customers/client";
import { btnPrimary, btnSecondary, ErrorBox } from "@/components/customers/ui";

const input =
  "w-full rounded-xl border border-line bg-ivory py-3 pl-8 pr-4 text-lg font-semibold text-ink outline-none focus:border-gold-deep";

/** Edit one price entry. Only the USD price and the active flag are editable; the rest is read-only. */
export default function EditPriceSheet({ price, categoryName, onClose, onSaved }) {
  const [value, setValue] = useState(String(price.priceUsd));
  const [active, setActive] = useState(price.isActive);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const priceRef = useRef(null);

  useEffect(() => {
    priceRef.current?.select();
    const onKey = (e) => e.key === "Escape" && !busy.current && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsed = priceValue.safeParse(value);
  const newPrice = parsed.success ? parsed.data : null;
  const diff = newPrice === null ? null : Math.round(newPrice * 100) - Math.round(price.priceUsd * 100);
  const changed = (newPrice !== null && diff !== 0) || active !== price.isActive;

  async function save(e) {
    e.preventDefault();
    if (busy.current) return;
    setError("");
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0].message);
      return;
    }
    setFieldError("");
    busy.current = true;
    setSaving(true);
    try {
      const body = {};
      if (diff !== 0) body.price_usd = newPrice;
      if (active !== price.isActive) body.is_active = active;
      const res = await apiFetch(`/api/catalogue/prices/${price.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      onSaved(res.price);
    } catch (err) {
      if (err instanceof ApiRequestError && err.fields?.price_usd) setFieldError(err.fields.price_usd);
      setError(err.message);
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/50 md:items-center" onMouseDown={(e) => e.target === e.currentTarget && !busy.current && onClose()}>
      <form
        onSubmit={save}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-label="Edit price"
        className="safe-bottom max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-ivory p-5 shadow-xl md:rounded-3xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-2xl font-semibold text-ink">Edit Price</h3>
            <p className="text-sm text-muted">{categoryName}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-muted"><X size={20} /></button>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-cream p-3 text-sm">
          <div><dt className="text-xs text-muted">Subtype</dt><dd className="font-medium text-ink">{price.subtype}</dd></div>
          <div><dt className="text-xs text-muted">Length</dt><dd className="font-medium text-ink">{price.length}&quot;</dd></div>
          <div><dt className="text-xs text-muted">Unit</dt><dd className="font-medium text-ink">{unitLabel(price.unit)}</dd></div>
        </dl>
        <p className="mt-1 text-xs text-muted">Category, subtype, length and unit can’t be changed here.</p>

        <div className="mt-4 grid grid-cols-2 gap-3 text-center">
          <div className="rounded-xl border border-line p-3">
            <p className="text-xs text-muted">Previous price</p>
            <p className="text-xl font-semibold text-ink">{formatUSD(price.priceUsd)}</p>
          </div>
          <div className="rounded-xl border border-gold-deep bg-champagne/30 p-3">
            <p className="text-xs text-muted">Updated price</p>
            <p className="text-xl font-semibold text-gold-deep">{newPrice === null ? "—" : formatUSD(newPrice)}</p>
            {diff !== null && diff !== 0 && (
              <p className={`text-xs ${diff > 0 ? "text-emerald-700" : "text-red-700"}`}>
                {diff > 0 ? "+" : "−"}{formatUSD(Math.abs(diff) / 100)}
              </p>
            )}
          </div>
        </div>

        <label htmlFor="price_usd" className="mt-4 block text-sm font-medium text-ink">Price (USD)</label>
        <div className="relative mt-1">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-semibold text-muted">$</span>
          <input
            id="price_usd"
            ref={priceRef}
            inputMode="decimal"
            value={value}
            onChange={(e) => { setValue(e.target.value); setFieldError(""); }}
            className={input}
            aria-invalid={!!fieldError}
            aria-describedby={fieldError ? "price-error" : undefined}
          />
        </div>
        {fieldError && <p id="price-error" role="alert" className="mt-1 text-sm text-red-700">{fieldError}</p>}
        {!fieldError && !parsed.success && value.trim() !== "" && <p className="mt-1 text-sm text-red-700">{parsed.error.issues[0].message}</p>}

        <label className="mt-4 flex items-center justify-between rounded-xl border border-line p-3">
          <span>
            <span className="block text-sm font-medium text-ink">Active</span>
            <span className="block text-xs text-muted">Inactive prices can’t be selected for new orders.</span>
          </span>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-6 w-6 accent-[#B08A32]" />
        </label>

        <p className="mt-3 text-xs text-muted">Changes apply to future orders only. Existing orders and invoices keep the price they were created with.</p>

        {error && <div className="mt-3"><ErrorBox message={error} /></div>}

        <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={saving} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={saving || !changed || !parsed.success} className={btnPrimary}>
            {saving && <Loader2 size={16} className="animate-spin" />}
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
