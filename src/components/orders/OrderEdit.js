"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Lock } from "lucide-react";
import { apiFetch, ApiRequestError } from "@/lib/customers/client";
import { useOrder } from "@/hooks/useOrders";
import { Skeleton } from "@/components/dashboard/parts";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import CustomerPicker from "./CustomerPicker";
import { selectClass } from "./PriceSelector";

export default function OrderEdit({ id }) {
  const { data: order, error, retry } = useOrder(id);
  if (error?.notFound) {
    return (
      <div className={`${card} p-8 text-center`}>
        <p className="text-xl font-semibold text-ink">Order not found</p>
        <Link href="/orders" className={`${btnPrimary} mt-4`}>Back to Orders</Link>
      </div>
    );
  }
  if (error) return <ErrorBox message={error.message} onRetry={retry} />;
  if (!order) return <div className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-48 w-full" /></div>;
  return <EditForm order={order} />;
}

function EditForm({ order }) {
  const router = useRouter();
  const [notes, setNotes] = useState(order.notes ?? "");
  const [customer, setCustomer] = useState(order.customer ? { ...order.customer } : null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const customerChanged = order.editing.customer && customer && customer.id !== order.customer?.id;
  const notesChanged = (notes.trim() || null) !== (order.notes ?? null);

  async function save() {
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(notesChanged ? { notes } : {}), ...(customerChanged ? { customer_id: customer.id, confirm: true } : {}) }),
      });
      router.push(`/orders/${order.id}?updated=1`);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Could not save. Please try again.");
      setConfirming(false);
      setSaving(false);
    }
  }

  const submit = (e) => {
    e.preventDefault();
    if (customerChanged) setConfirming(true);
    else save();
  };

  return (
    <form onSubmit={submit}>
      <PageHeader title={`Edit ${order.orderNumber}`} back={{ href: `/orders/${order.id}`, label: "Order" }} />

      <div className="space-y-4">
        <section className={`${card} p-4`}>
          <h3 className="mb-2 text-xl font-semibold text-ink">Notes</h3>
          <textarea aria-label="Order notes" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className={selectClass} />
        </section>

        <section className={`${card} p-4`}>
          <h3 className="mb-2 text-xl font-semibold text-ink">Customer</h3>
          {order.editing.customer ? (
            <>
              <CustomerPicker customer={customer} onSelect={setCustomer} />
              <p className="mt-2 text-xs text-muted">Changing the customer needs confirmation. This order has no invoice yet.</p>
            </>
          ) : (
            <>
              <p className="text-ink">{order.customer?.name}</p>
              <p className="mt-2 flex items-start gap-1.5 text-xs text-muted"><Lock size={12} className="mt-0.5 shrink-0" />Locked: the customer is part of the invoice record.</p>
            </>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-cream p-4 text-sm text-ink/80">
          <p className="flex items-center gap-1.5 font-semibold text-ink"><Lock size={14} />Items, prices and quantities</p>
          <p className="mt-1">{order.editing.reason}</p>
          <p className="mt-1 text-xs text-muted">To correct them, cancel this order and create a new one. Invoice totals and payments are never changed from this screen.</p>
        </section>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        <div className="flex gap-3">
          <Link href={`/orders/${order.id}`} className={`${btnSecondary} flex-1`}>Cancel</Link>
          <button type="submit" disabled={saving || (!notesChanged && !customerChanged)} className={`${btnPrimary} flex-1`}>
            {saving && <Loader2 size={16} className="animate-spin" />}Save changes
          </button>
        </div>
      </div>

      {confirming && (
        <div role="dialog" aria-modal="true" aria-label="Confirm customer change" className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/50 p-4 sm:items-center">
          <div className={`${card} w-full max-w-sm p-5`}>
            <h4 className="text-2xl font-semibold text-ink">Change customer?</h4>
            <p className="mt-2 text-sm text-ink/80">
              Order <strong>{order.orderNumber}</strong> will move from <strong>{order.customer?.name}</strong> to <strong>{customer.name}</strong>.
            </p>
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={() => setConfirming(false)} disabled={saving} className={`${btnSecondary} flex-1`}>Go back</button>
              <button type="button" onClick={save} disabled={saving} className={`${btnPrimary} flex-1`}>
                {saving && <Loader2 size={16} className="animate-spin" />}Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
