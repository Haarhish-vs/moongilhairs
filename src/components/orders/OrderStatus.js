"use client";

import { useState } from "react";
import { Loader2, ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { StatusBadge } from "@/components/dashboard/parts";
import { card, btnPrimary, btnSecondary } from "@/components/customers/ui";
import { STATUS_LABEL, allowedNext, needsConfirmation } from "@/lib/orders/status";

/** Status card: shows the current status, lets the admin pick an allowed next status, and confirms first. */
export default function OrderStatus({ order, onChanged }) {
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = allowedNext(order.status);
  const hasMoney = order.financials.paid > 0;

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/api/orders/${order.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: target, confirm: true }),
      });
      setTarget(null);
      await onChanged(`Status changed to ${STATUS_LABEL[target]}.`);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  return (
    <section className={`${card} p-4`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xl font-semibold text-gold-deep">Order Status</h3>
        <StatusBadge status={order.status} />
      </div>

      {options.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No further status changes are available.</p>
      ) : (
        <>
          <p className="mt-3 text-sm text-muted">Change status to:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {options.map((s) => (
              <button key={s} type="button" onClick={() => { setError(""); setTarget(s); }} className={`${btnSecondary} !px-3 !py-1.5`}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="mt-3 text-xs text-muted">Changing the status never changes the invoice or payments. “Completed” does not mean “Paid”.</p>

      {target && (
        <div role="dialog" aria-modal="true" aria-label="Confirm status change" className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/50 p-4 sm:items-center">
          <div className={`${card} w-full max-w-sm p-5`}>
            <h4 className="text-2xl font-semibold text-ink">Confirm status change</h4>
            <div className="mt-3 flex items-center justify-center gap-3 rounded-xl bg-cream p-3">
              <StatusBadge status={order.status} />
              <ArrowRight size={16} className="text-muted" />
              <StatusBadge status={target} />
            </div>
            <p className="mt-3 text-sm text-ink/80">
              Order <strong>{order.orderNumber}</strong> will change from <strong>{STATUS_LABEL[order.status]}</strong> to <strong>{STATUS_LABEL[target]}</strong>.
            </p>
            {target === "cancelled" && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Cancelling keeps the order, its items and its invoice
                {hasMoney ? " and does not refund or change the recorded payments" : ""}. Handle any invoice or refund separately.
              </p>
            )}
            {needsConfirmation(order.status, target) && target !== "cancelled" && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This reopens a finished order.</p>
            )}
            {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={() => setTarget(null)} disabled={busy} className={`${btnSecondary} flex-1`}>Keep {STATUS_LABEL[order.status]}</button>
              <button type="button" onClick={confirm} disabled={busy} className={`${btnPrimary} flex-1`}>
                {busy && <Loader2 size={16} className="animate-spin" />}Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
