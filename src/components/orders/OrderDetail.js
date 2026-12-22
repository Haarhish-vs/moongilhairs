"use client";

import { useState } from "react";
import Link from "next/link";
import { Pencil, Phone, Mail, MapPin, Lock } from "lucide-react";
import { formatDate, formatTimestamp, formatUSD } from "@/lib/format";
import { unitLabel } from "@/lib/catalogue/units";
import { apiFetch } from "@/lib/customers/client";
import { useOrder } from "@/hooks/useOrders";
import { StatusBadge, Skeleton } from "@/components/dashboard/parts";
import DeleteButton from "@/components/common/DeleteButton";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox, Banner } from "@/components/customers/ui";
import OrderStatus from "./OrderStatus";

const qty = (n) => String(Number(n));

function Line({ label, value, strong }) {
  return (
    <div className={`flex justify-between py-1.5 ${strong ? "text-lg font-semibold text-ink" : "text-sm text-ink/80"}`}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
}

export default function OrderDetail({ id, notice }) {
  const { data: order, error, retry, setData } = useOrder(id);
  const [banner, setBanner] = useState(notice ?? "");

  async function refreshAfter(message) {
    setData(await apiFetch(`/api/orders/${id}`));
    setBanner(message);
  }

  if (error?.notFound) {
    return (
      <div className={`${card} p-8 text-center`}>
        <p className="text-xl font-semibold text-ink">Order not found</p>
        <p className="mt-1 text-sm text-muted">This order doesn’t exist or may have been removed.</p>
        <Link href="/orders" className={`${btnPrimary} mt-4`}>Back to Orders</Link>
      </div>
    );
  }
  if (error) return <ErrorBox message={error.message} onRetry={retry} />;
  if (!order) return <div className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-48 w-full" /><Skeleton className="h-64 w-full" /></div>;

  const f = order.financials;
  return (
    <div>
      <PageHeader
        title={order.orderNumber}
        subtitle={`${formatDate(order.orderDate)} · ${order.items.length} ${order.items.length === 1 ? "item" : "items"}`}
        back={{ href: "/orders", label: "Orders" }}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <Link href={`/orders/${order.id}/edit`} className={btnSecondary}><Pencil size={16} />Edit</Link>
            <DeleteButton endpoint={`/api/orders/${order.id}`} confirmText={order.orderNumber} redirectTo="/orders" title={`Delete order ${order.orderNumber}?`}
              consequences={[
                `The order and its ${order.items.length} ${order.items.length === 1 ? "item" : "items"}`,
                order.invoice ? `Invoice ${order.invoice.invoiceNumber}` : "No invoice is attached",
                order.payments.length ? `${order.payments.length} recorded ${order.payments.length === 1 ? "payment" : "payments"}` : "No payments are recorded",
                "Any shipments for this order",
              ]} />
          </div>
        }
      />
      {banner && <Banner onClose={() => setBanner("")}>{banner}</Banner>}
      {order.warnings.map((w) => <p key={w} role="alert" className="mb-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{w}</p>)}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          <OrderStatus order={order} onChanged={refreshAfter} />

          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Customer</h3>
            {order.customer ? (
              <div className="mt-2 space-y-1 text-sm text-ink/80">
                <p className="text-lg font-semibold text-ink">{order.customer.name}</p>
                <p className="flex items-center gap-2"><Phone size={14} className="text-gold-deep" />{order.customer.phone}</p>
                {order.customer.email && <p className="flex items-center gap-2 break-all"><Mail size={14} className="text-gold-deep" />{order.customer.email}</p>}
                {(order.customer.address || order.customer.country) && (
                  <p className="flex items-start gap-2 whitespace-pre-line"><MapPin size={14} className="mt-0.5 shrink-0 text-gold-deep" />{[order.customer.address, order.customer.country].filter(Boolean).join("\n")}</p>
                )}
                <Link href={`/customers/${order.customer.id}`} className={`${btnSecondary} mt-2 !px-3 !py-1.5`}>View customer</Link>
              </div>
            ) : <p className="mt-2 text-sm text-muted">Customer record not found.</p>}
          </section>

          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Order Information</h3>
            <dl className="mt-2 divide-y divide-line text-sm">
              <div className="flex justify-between py-2"><dt className="text-muted">Order number</dt><dd className="font-medium text-ink">{order.orderNumber}</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Order date</dt><dd className="text-ink">{formatDate(order.orderDate)}</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Status</dt><dd><StatusBadge status={order.status} /></dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Last updated</dt><dd className="text-ink">{formatTimestamp(order.updatedAt, true)}</dd></div>
              <div className="py-2"><dt className="text-muted">Notes</dt><dd className="mt-1 whitespace-pre-line break-words text-ink">{order.notes || <span className="text-muted/60">—</span>}</dd></div>
            </dl>
          </section>
        </div>

        <div className="space-y-4">
          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Hair Items</h3>
            <ul className="mt-2 divide-y divide-line">
              {order.items.map((i) => (
                <li key={i.id} className="py-3">
                  <p className="font-medium text-ink">{i.category}</p>
                  <p className="text-sm text-muted">{i.style} · {i.length}&quot; · {unitLabel(i.unit)}</p>
                  {i.style !== i.subtype && <p className="text-xs text-muted/80">Catalogue price: {i.subtype}</p>}
                  <div className="mt-1 flex items-center justify-between text-sm">
                    <span className="text-ink/80">{qty(i.quantity)} × {formatUSD(i.unitPrice)}</span>
                    <span className="font-semibold text-ink">{formatUSD(i.lineTotal)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Lock size={12} />Prices are the amounts saved when the order was placed.</p>
          </section>

          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Financial Summary</h3>
            <div className="mt-2 divide-y divide-line">
              <Line label="Subtotal" value={formatUSD(f.subtotal)} />
              <Line label="Shipping" value={formatUSD(f.shipping)} />
              <Line label="Total" value={formatUSD(f.total)} strong />
              {f.source === "invoice" ? (
                <>
                  <Line label="Paid" value={formatUSD(f.paid)} />
                  <Line label="Balance due" value={formatUSD(f.balance)} strong />
                </>
              ) : (
                <p className="py-2 text-sm text-muted">No invoice has been created for this order yet.</p>
              )}
            </div>
            {order.invoice && (
              <p className="mt-2 text-xs text-muted">
                Invoice <Link href={`/invoices/${order.invoice.id}`} className="font-medium text-gold-deep underline-offset-2 hover:underline">{order.invoice.invoiceNumber}</Link> · <span className="capitalize">{order.invoice.status.replace("_", " ")}</span> · due {formatDate(order.invoice.dueDate)}
              </p>
            )}
            {order.payments.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-line pt-2 text-xs text-muted">
                {order.payments.map((p) => <li key={p.id} className="flex justify-between"><span>{formatDate(p.date)}{p.method ? ` · ${p.method}` : ""}</span><span>{formatUSD(p.amount)}</span></li>)}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
