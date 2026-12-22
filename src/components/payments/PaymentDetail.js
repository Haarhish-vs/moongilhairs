"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Phone, Mail, MapPin, FileText } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { formatDate, formatTimestamp, formatUSD } from "@/lib/format";
import DeleteButton from "@/components/common/DeleteButton";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import { StatusBadge, Skeleton } from "@/components/dashboard/parts";

export default function PaymentDetail({ id }) {
  const [state, setState] = useState({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/payments/${id}`)
      .then((data) => alive && setState({ data, error: null }))
      .catch((e) => alive && setState({ data: null, error: { message: e.message, notFound: e.status === 404 } }));
    return () => { alive = false; };
  }, [id, attempt]);

  const { data: p, error } = state;
  if (error?.notFound) {
    return (
      <div className={`${card} p-8 text-center`}>
        <p className="text-xl font-semibold text-ink">Payment not found</p>
        <p className="mt-1 text-sm text-muted">This payment doesn’t exist.</p>
        <Link href="/payments" className={`${btnPrimary} mt-4`}>Back to Payments</Link>
      </div>
    );
  }
  if (error) return <ErrorBox message={error.message} onRetry={() => { setState({ data: null, error: null }); setAttempt((a) => a + 1); }} />;
  if (!p) return <div className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>;

  const c = p.customer;
  const row = "flex justify-between gap-4 py-2";
  return (
    <div>
      <PageHeader title={formatUSD(p.amount)} subtitle={p.reference} back={{ href: "/payments", label: "Payments" }} action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {p.invoice && <StatusBadge status={p.invoice.status} />}
          <DeleteButton endpoint={`/api/payments/${p.id}`} confirmText={p.reference} redirectTo="/payments" title={`Delete payment ${p.reference}?`}
            consequences={[
              `This ${formatUSD(p.amount)} payment record`,
              p.invoice ? `Invoice ${p.invoice.invoiceNumber} is recalculated: its paid amount, balance and status update automatically` : "No invoice is linked",
            ]} />
        </div>
      } />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Payment</h3>
            <dl className="mt-2 divide-y divide-line text-sm">
              <div className={row}><dt className="text-muted">Reference</dt><dd className="font-medium text-ink">{p.reference}</dd></div>
              <div className={row}><dt className="text-muted">Amount</dt><dd className="font-semibold text-ink">{formatUSD(p.amount)}</dd></div>
              <div className={row}><dt className="text-muted">Payment date</dt><dd className="text-ink">{formatDate(p.date)}</dd></div>
              <div className={row}><dt className="text-muted">Method</dt><dd className="text-ink">{p.method || "—"}</dd></div>
              <div className={row}><dt className="text-muted">Transaction reference</dt><dd className="break-all text-right text-ink">{p.transactionReference || "—"}</dd></div>
              <div className={row}><dt className="text-muted">Recorded</dt><dd className="text-ink">{formatTimestamp(p.createdAt, true)}</dd></div>
            </dl>
            <p className="mt-3 border-t border-line pt-3 text-sm text-ink/80"><span className="text-muted">Notes: </span>{p.notes || "—"}</p>
            <p className="mt-3 text-xs text-muted">Payments are permanent financial records and can’t be edited or deleted.</p>
          </section>

          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Customer</h3>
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
        </div>

        <div className="space-y-4">
          {p.invoice && (
            <section className={`${card} p-4`}>
              <h3 className="text-xl font-semibold text-gold-deep">Invoice</h3>
              <dl className="mt-2 divide-y divide-line text-sm">
                <div className={row}><dt className="text-muted">Invoice number</dt><dd className="font-medium text-ink">{p.invoice.invoiceNumber}</dd></div>
                {p.order && <div className={row}><dt className="text-muted">Order</dt><dd><Link href={`/orders/${p.order.id}`} className="font-medium text-gold-deep">{p.order.orderNumber}</Link></dd></div>}
                <div className={row}><dt className="text-muted">Invoice total</dt><dd className="text-ink">{formatUSD(p.invoice.total)}</dd></div>
                <div className={row}><dt className="text-muted">Total paid</dt><dd className="text-ink">{formatUSD(p.invoice.paid)}</dd></div>
                <div className={row}><dt className="text-muted">Balance due</dt><dd className="font-semibold text-gold-deep">{formatUSD(p.invoice.balance)}</dd></div>
              </dl>
              <Link href={`/invoices/${p.invoice.id}`} className={`${btnPrimary} mt-3 w-full`}><FileText size={16} />View invoice</Link>
            </section>
          )}
          <section className={`${card} p-4`}>
            <h3 className="text-xl font-semibold text-gold-deep">Payment history for this invoice</h3>
            <ul className="mt-2 divide-y divide-line text-sm">
              {p.history.map((h) => (
                <li key={h.id} className={`flex items-center justify-between py-2 ${h.current ? "font-semibold text-ink" : "text-ink/80"}`}>
                  {h.current ? <span>{formatDate(h.date)} · {h.method || "—"} <span className="text-xs text-gold-deep">(this payment)</span></span>
                    : <Link href={`/payments/${h.id}`} className="hover:underline">{formatDate(h.date)} · {h.method || "—"}</Link>}
                  <span>{formatUSD(h.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
