"use client";

import { useState } from "react";
import Link from "next/link";
import { Phone, Mail, MapPin, Pencil, Loader2 } from "lucide-react";
import { formatDate, formatTimestamp, formatUSD } from "@/lib/format";
import { apiFetch } from "@/lib/customers/client";
import { useInvoice } from "@/hooks/useInvoices";
import { StatusBadge, Skeleton } from "@/components/dashboard/parts";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox, Banner } from "@/components/customers/ui";
import { selectClass } from "@/components/orders/PriceSelector";
import InvoiceActions from "./InvoiceActions";
import InvoicePreview from "./InvoicePreview";
import InvoiceTotals from "./InvoiceTotals";

function DueDateEditor({ invoice, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(invoice.dueDate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      onSaved(await apiFetch(`/api/invoices/${invoice.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ due_date: value }) }));
      setEditing(false);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  if (!editing) {
    return (
      <span className="flex items-center gap-2">
        {formatDate(invoice.dueDate)}
        {invoice.editing.dueDate && (
          <button type="button" aria-label="Edit due date" onClick={() => setEditing(true)} className="text-gold-deep"><Pencil size={14} /></button>
        )}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex items-center gap-2">
        <input type="date" aria-label="Due date" min={invoice.issueDate} value={value} onChange={(e) => setValue(e.target.value)} className={`${selectClass} !w-auto !py-1.5`} />
        <button type="button" onClick={save} disabled={busy || !value} className={`${btnPrimary} !px-3 !py-1.5`}>{busy ? <Loader2 size={14} className="animate-spin" /> : "Save"}</button>
        <button type="button" onClick={() => { setEditing(false); setError(""); setValue(invoice.dueDate ?? ""); }} className={`${btnSecondary} !px-3 !py-1.5`}>Cancel</button>
      </span>
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </span>
  );
}

export default function InvoiceDetail({ id }) {
  const { data: invoice, error, retry, setData } = useInvoice(id);
  const [banner, setBanner] = useState("");

  if (error?.notFound) {
    return (
      <div className={`${card} p-8 text-center`}>
        <p className="text-xl font-semibold text-ink">Invoice not found</p>
        <p className="mt-1 text-sm text-muted">This invoice doesn’t exist or may have been removed.</p>
        <Link href="/invoices" className={`${btnPrimary} mt-4`}>Back to Invoices</Link>
      </div>
    );
  }
  if (error) return <ErrorBox message={error.message} onRetry={retry} />;
  if (!invoice) return <div className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-16 w-full" /><Skeleton className="h-64 w-full" /></div>;

  const c = invoice.customer;
  return (
    <div>
      <PageHeader
        title={invoice.invoiceNumber}
        subtitle={invoice.order ? `Order ${invoice.order.orderNumber}` : undefined}
        back={{ href: "/invoices", label: "Invoices" }}
        action={
          <span className="flex items-center gap-2">
            {!invoice.cancelled && invoice.balance > 0 && (
              <Link href={`/payments/new?invoice=${invoice.id}`} className={`${btnPrimary} !px-3 !py-1.5`}>Record Payment</Link>
            )}
            <StatusBadge status={invoice.status} />
          </span>
        }
      />
      {banner && <Banner onClose={() => setBanner("")}>{banner}</Banner>}
      {invoice.cancelled && <p className="mb-3 rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-700">This invoice is cancelled and is not counted in any financial totals.</p>}
      {invoice.warnings.map((w) => <p key={w} role="alert" className="mb-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{w}</p>)}

      <div className={`${card} mb-4 p-4`}><InvoiceActions invoice={invoice} /></div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Invoice</h3>
            <dl className="mt-2 divide-y divide-line text-sm">
              <div className="flex justify-between py-2"><dt className="text-muted">Invoice number</dt><dd className="font-medium text-ink">{invoice.invoiceNumber}</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Order</dt><dd>{invoice.order ? <Link href={`/orders/${invoice.order.id}`} className="font-medium text-gold-deep">{invoice.order.orderNumber}</Link> : "—"}</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Invoice date</dt><dd className="text-ink">{formatDate(invoice.issueDate)}</dd></div>
              <div className="flex items-center justify-between py-2"><dt className="text-muted">Due date</dt><dd className="text-ink"><DueDateEditor key={invoice.updatedAt} invoice={invoice} onSaved={(d) => { setData(d); setBanner("Due date updated."); }} /></dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Currency</dt><dd className="text-ink">USD ($)</dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Status</dt><dd><StatusBadge status={invoice.status} /></dd></div>
              <div className="flex justify-between py-2"><dt className="text-muted">Last updated</dt><dd className="text-ink">{formatTimestamp(invoice.updatedAt, true)}</dd></div>
            </dl>
          </section>

          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Bill To</h3>
            {c ? (
              <div className="mt-2 space-y-1 text-sm text-ink/80">
                <p className="text-lg font-semibold text-ink">{c.name}</p>
                <p className="flex items-center gap-2"><Phone size={14} className="text-gold-deep" />{c.phone}</p>
                {c.email && <p className="flex items-center gap-2 break-all"><Mail size={14} className="text-gold-deep" />{c.email}</p>}
                {(c.address || c.country) && <p className="flex items-start gap-2 whitespace-pre-line"><MapPin size={14} className="mt-0.5 shrink-0 text-gold-deep" />{[c.address, c.country].filter(Boolean).join("\n")}</p>}
                <Link href={`/customers/${c.id}`} className={`${btnSecondary} mt-2 !px-3 !py-1.5`}>View customer</Link>
              </div>
            ) : <p className="mt-2 text-sm text-muted">Customer record not found.</p>}
          </section>

          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Terms and Notes</h3>
            <p className="mt-2 whitespace-pre-line break-words text-sm text-ink/80">{invoice.termsAndNotes || <span className="text-muted/70">—</span>}</p>
          </section>
        </div>

        <div className="space-y-4">
          <InvoicePreview items={invoice.items} />
          <section className={`${card} p-4`}>
            <h3 className="mb-1 text-xl font-semibold text-gold-deep">Totals</h3>
            <InvoiceTotals invoice={invoice} />
            {invoice.payments.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-line pt-2 text-xs text-muted">
                {invoice.payments.map((p) => <li key={p.id}><Link href={`/payments/${p.id}`} className="flex justify-between hover:underline"><span>{formatDate(p.date)}{p.method ? ` · ${p.method}` : ""}</span><span>{formatUSD(p.amount)}</span></Link></li>)}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
