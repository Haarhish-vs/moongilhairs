"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pencil } from "lucide-react";
import { formatDate, formatTimestamp, formatUSD } from "@/lib/format";
import { useCustomer } from "@/hooks/useCustomer";
import { StatusBadge, Skeleton } from "@/components/dashboard/parts";
import DeleteButton from "@/components/common/DeleteButton";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox, Banner } from "./ui";

function Row({ label, children }) {
  return (
    <div className="py-3">
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line break-words text-base text-ink">{children || <span className="text-muted/60">—</span>}</dd>
    </div>
  );
}

export default function CustomerDetail({ id }) {
  const params = useSearchParams();
  const [banner, setBanner] = useState(params.get("created") ? "Customer added successfully." : params.get("updated") ? "Customer updated successfully." : "");
  const { data, error, retry } = useCustomer(id);

  useEffect(() => { if (banner) window.history.replaceState(null, "", window.location.pathname); }, [banner]);

  if (error?.notFound) {
    return (
      <div className={`${card} p-8 text-center`}>
        <p className="text-xl font-semibold text-ink">Customer not found</p>
        <p className="mt-1 text-sm text-muted">This customer doesn’t exist or may have been removed.</p>
        <Link href="/customers" className={`${btnPrimary} mt-4`}>Back to Customers</Link>
      </div>
    );
  }
  if (error) return <ErrorBox message={error.message} onRetry={retry} />;
  if (!data) {
    return <div className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-64 w-full" /><Skeleton className="h-32 w-full" /></div>;
  }

  const { customer: c, orders } = data;
  return (
    <div>
      {banner && <Banner onClose={() => setBanner("")}>{banner}</Banner>}
      <PageHeader
        title={c.name}
        back={{ href: "/customers", label: "Customers" }}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <Link href={`/customers/${c.id}/edit`} className={btnPrimary}><Pencil size={16} />Edit</Link>
            <DeleteButton endpoint={`/api/customers/${c.id}`} confirmText={c.name} redirectTo="/customers" title={`Delete ${c.name}?`}
              consequences={[
                "The customer record",
                orders.length ? `${orders.length} ${orders.length === 1 ? "order" : "orders"}, with all items, invoices, payments and shipments` : "No orders, invoices or payments are attached",
              ]} />
          </div>
        }
      />

      <div className="grid gap-4 md:grid-cols-2">
        <section className={`${card} p-4`}>
          <h3 className="text-xl font-semibold text-gold-deep">Contact</h3>
          <dl className="divide-y divide-line">
            <Row label="Phone">{c.phone}</Row>
            <Row label="Email">{c.email}</Row>
            <Row label="Country">{c.country}</Row>
            <Row label="Address">{c.address}</Row>
            <Row label="Notes">{c.notes}</Row>
            <Row label="Created">{formatTimestamp(c.created_at, true)}</Row>
            <Row label="Last updated">{formatTimestamp(c.updated_at, true)}</Row>
          </dl>
        </section>

        <section className={`${card} p-4`}>
          <h3 className="text-xl font-semibold text-gold-deep">Order History</h3>
          {orders.length === 0 ? (
            <p className="mt-3 rounded-xl bg-cream py-8 text-center text-sm text-muted">No orders yet for this customer.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {orders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link href={`/orders/${o.id}`} className="block truncate font-medium text-gold-deep underline-offset-2 hover:underline">{o.orderNumber}</Link>
                    <p className="text-xs text-muted">{formatDate(o.orderDate)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusBadge status={o.status} />
                    <p className="mt-1 text-sm font-semibold text-ink">
                      {o.invoiceTotal === null ? <span className="font-normal text-muted/70">No invoice</span> : formatUSD(o.invoiceTotal)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-5"><Link href="/customers" className={btnSecondary}>← Return to Customer List</Link></div>
    </div>
  );
}
