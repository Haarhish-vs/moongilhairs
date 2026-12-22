"use client";

import { formatUSD } from "@/lib/format";

function Row({ label, value, bold }) {
  return (
    <div className={`flex justify-between border-b border-line py-2 text-sm ${bold ? "font-semibold text-ink" : "text-ink/80"}`}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
}

/** Totals block mirroring the PDF: subtotal, shipping, total, paid and a prominent balance due. */
export default function InvoiceTotals({ invoice }) {
  return (
    <div>
      <Row label="Subtotal" value={formatUSD(invoice.subtotal)} />
      <Row label="Shipping" value={formatUSD(invoice.shipping)} />
      <Row label="Total" value={formatUSD(invoice.total)} bold />
      <Row label="Paid" value={formatUSD(invoice.paid)} />
      <div className="mt-3 flex items-center justify-between rounded-xl bg-gold-deep px-4 py-3 text-ivory">
        <span className="text-sm font-semibold">Balance Due</span>
        <span className="text-xl font-semibold">{formatUSD(invoice.balance)}</span>
      </div>
    </div>
  );
}
