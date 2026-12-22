"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Search, Loader2, CheckCircle2, User, Phone } from "lucide-react";
import { apiFetch, ApiRequestError } from "@/lib/customers/client";
import { formatDate, formatUSD, todayYMD } from "@/lib/format";
import { parseMoneyCents } from "@/lib/orders/money";
import { PAYMENT_METHODS } from "@/lib/payments/schema";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import { StatusBadge, Skeleton } from "@/components/dashboard/parts";
import { selectClass } from "@/components/orders/PriceSelector";

const label = "mb-1 block text-sm font-medium text-ink";
const fieldError = "mt-1 text-xs text-red-700";

function InvoiceSummary({ invoice }) {
  const c = invoice.customer;
  return (
    <div className={`${card} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink">{invoice.invoiceNumber}</p>
          <p className="text-xs text-muted">Invoice date {formatDate(invoice.issueDate)}</p>
        </div>
        <StatusBadge status={invoice.status} />
      </div>
      {c && (
        <div className="mt-3 space-y-0.5 text-sm text-ink/80">
          <p className="flex items-center gap-2 font-medium text-ink"><User size={14} className="text-gold-deep" />{c.name}</p>
          <p className="flex items-center gap-2"><Phone size={14} className="text-gold-deep" />{c.phone}</p>
        </div>
      )}
      <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
        <div><dt className="text-xs text-muted">Invoice total</dt><dd className="font-semibold text-ink">{formatUSD(invoice.total)}</dd></div>
        <div><dt className="text-xs text-muted">Already paid</dt><dd className="font-medium text-ink">{formatUSD(invoice.paid)}</dd></div>
        <div className="text-right"><dt className="text-xs text-muted">Outstanding</dt><dd className="font-semibold text-gold-deep">{formatUSD(invoice.balance)}</dd></div>
      </dl>
    </div>
  );
}

function InvoicePicker({ onPick }) {
  const [input, setInput] = useState("");
  const [state, setState] = useState({ key: null, rows: [], error: "" });
  const q = input.trim();

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      apiFetch(`/api/payments/invoices?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((d) => setState({ key: q, rows: d.invoices, error: "" }))
        .catch((e) => e.name !== "AbortError" && setState({ key: q, rows: [], error: e.message }));
    }, q ? 300 : 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  const loading = state.key !== q;
  return (
    <div>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Search invoice number or customer name" aria-label="Search invoices" className={`${selectClass} py-3 pl-10`} />
      </div>
      <p className="mt-2 text-xs text-muted">Only invoices with an outstanding balance are listed. Cancelled invoices can’t take payments.</p>
      <ul className="mt-3 space-y-2">
        {loading ? [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-16 w-full" /></li>)
          : state.error ? <li className="text-sm text-red-700">{state.error}</li>
          : state.rows.length === 0 ? <li className="text-sm text-muted">{q ? "No unpaid invoices match your search." : "There are no invoices with an outstanding balance."}</li>
          : state.rows.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => onPick(i)} className={`${card} flex w-full items-center justify-between gap-3 p-3 text-left active:bg-cream`}>
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">{i.invoiceNumber}</span>
                  <span className="block truncate text-sm text-ink/70">{i.customer?.name ?? "Unknown customer"}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-xs text-muted">Balance</span>
                  <span className="block font-semibold text-gold-deep">{formatUSD(i.balance)}</span>
                </span>
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

export default function RecordPaymentForm() {
  const router = useRouter();
  const preselect = useSearchParams().get("invoice");
  const [invoice, setInvoice] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [loadingInvoice, setLoadingInvoice] = useState(!!preselect);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayYMD());
  const [method, setMethod] = useState("Bank Transfer");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState({});
  const [step, setStep] = useState("form"); // form -> confirm -> saving -> done
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(null);
  const idempotencyKey = useRef(crypto.randomUUID());

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!preselect) return undefined;
    let alive = true;
    apiFetch(`/api/payments/invoices?id=${encodeURIComponent(preselect)}`)
      .then((d) => { if (alive) { setInvoice(d.invoices[0]); setLoadingInvoice(false); } })
      .catch((e) => { if (alive) { setLoadError(e.status === 404 ? "That invoice doesn’t exist." : e.message); setLoadingInvoice(false); } });
    return () => { alive = false; };
  }, [preselect, attempt]);
  const retryLoad = () => { setLoadError(""); setLoadingInvoice(true); setAttempt((a) => a + 1); };

  const amountCents = parseMoneyCents(amount);
  const newBalance = invoice && amountCents ? invoice.balance - amountCents / 100 : null;
  const blocked = invoice && (invoice.cancelled ? "This invoice is cancelled and can’t accept payments." : invoice.balance <= 0 ? "This invoice is already fully paid." : "");

  function review() {
    const e = {};
    if (!amount.trim()) e.amount = "Enter the payment amount";
    else if (amountCents === null) e.amount = "Enter a valid USD amount (up to 2 decimals)";
    else if (amountCents <= 0) e.amount = "The amount must be greater than $0.00";
    else if (amountCents > Math.round(invoice.balance * 100)) e.amount = `The payment can’t be more than the outstanding balance of ${formatUSD(invoice.balance)}`;
    if (!date) e.payment_date = "Select the payment date";
    else if (date > todayYMD()) e.payment_date = "The payment date can’t be in the future";
    setErrors(e);
    setFormError("");
    if (Object.keys(e).length === 0) setStep("confirm");
  }

  async function save() {
    setStep("saving");
    try {
      const result = await apiFetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey.current },
        body: JSON.stringify({ invoice_id: invoice.id, amount: (amountCents / 100).toFixed(2), payment_date: date, payment_method: method, transaction_reference: reference, notes }),
      });
      setDone(result);
      setStep("done");
      setTimeout(() => router.push(`/payments/${result.payment.id}`), 1800);
    } catch (err) {
      const f = err instanceof ApiRequestError ? err.fields ?? {} : {};
      setErrors(f);
      setFormError(err.message || "The payment could not be saved.");
      setStep("form");
    }
  }

  if (step === "done" && done) {
    return (
      <div className={`${card} flex flex-col items-center gap-2 p-8 text-center`}>
        <CheckCircle2 size={40} className="text-emerald-600" />
        <p className="text-2xl font-semibold text-ink">Payment recorded</p>
        <p className="text-sm text-muted">{done.payment.reference} · {formatUSD(done.payment.amount)} on {done.invoice.invoiceNumber}</p>
        <p className="text-sm text-ink/80">Outstanding balance now {formatUSD(done.invoice.balance)} · <StatusBadge status={done.invoice.status} /></p>
        <Link href={`/payments/${done.payment.id}`} className={`${btnPrimary} mt-3`}>View payment</Link>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Record Payment" subtitle="Add a payment received against an invoice" back={{ href: "/payments", label: "Payments" }} />

      {!invoice ? (
        loadingInvoice ? <Skeleton className="h-40 w-full" />
        : loadError ? <ErrorBox message={loadError} onRetry={preselect ? retryLoad : undefined} />
        : <section className={`${card} p-4`}><h3 className="mb-3 text-xl font-semibold text-gold-deep">Select invoice</h3><InvoicePicker onPick={(i) => { setInvoice(i); setErrors({}); }} /></section>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <InvoiceSummary invoice={invoice} />
            {step === "form" && !preselect && <button type="button" onClick={() => { setInvoice(null); setAmount(""); setErrors({}); }} className={btnSecondary}>Choose a different invoice</button>}
            {blocked && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{blocked}</p>}
          </div>

          {!blocked && (
            <section className={`${card} p-4`}>
              {step === "confirm" || step === "saving" ? (
                <div>
                  <h3 className="text-xl font-semibold text-gold-deep">Confirm payment</h3>
                  <dl className="mt-3 divide-y divide-line text-sm">
                    <div className="flex justify-between py-2"><dt className="text-muted">Invoice</dt><dd className="font-medium text-ink">{invoice.invoiceNumber}</dd></div>
                    <div className="flex justify-between py-2"><dt className="text-muted">Customer</dt><dd className="text-ink">{invoice.customer?.name}</dd></div>
                    <div className="flex justify-between py-2"><dt className="text-muted">Amount</dt><dd className="text-lg font-semibold text-ink">{formatUSD(amountCents / 100)}</dd></div>
                    <div className="flex justify-between py-2"><dt className="text-muted">Date · method</dt><dd className="text-ink">{formatDate(date)} · {method || "—"}</dd></div>
                    <div className="flex justify-between py-2"><dt className="text-muted">Balance after payment</dt><dd className="font-semibold text-gold-deep">{formatUSD(newBalance)}</dd></div>
                  </dl>
                  <p className="mt-3 text-xs text-muted">Payments are permanent financial records. They can’t be edited or deleted afterwards.</p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button type="button" className={btnSecondary} disabled={step === "saving"} onClick={() => setStep("form")}>Back</button>
                    <button type="button" className={btnPrimary} disabled={step === "saving"} onClick={save}>
                      {step === "saving" ? <><Loader2 size={16} className="animate-spin" />Saving…</> : "Confirm & record"}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); review(); }} noValidate>
                  <h3 className="mb-3 text-xl font-semibold text-gold-deep">Payment details</h3>
                  {formError && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</p>}
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="amount" className={label}>Amount (USD) *</label>
                      <input id="amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={selectClass} aria-invalid={!!errors.amount} />
                      <div className="mt-1 flex items-center justify-between">
                        <span className={errors.amount ? fieldError : "text-xs text-muted"}>{errors.amount ?? (newBalance !== null && amountCents > 0 && newBalance >= 0 ? `Balance after payment: ${formatUSD(newBalance)}` : `Up to ${formatUSD(invoice.balance)}`)}</span>
                        <button type="button" className="text-xs font-medium text-gold-deep" onClick={() => setAmount(invoice.balance.toFixed(2))}>Pay full balance</button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="date" className={label}>Payment date *</label>
                      <input id="date" type="date" max={todayYMD()} value={date} onChange={(e) => setDate(e.target.value)} className={selectClass} aria-invalid={!!errors.payment_date} />
                      {errors.payment_date && <p className={fieldError}>{errors.payment_date}</p>}
                    </div>
                    <div>
                      <label htmlFor="method" className={label}>Payment method</label>
                      <select id="method" value={method} onChange={(e) => setMethod(e.target.value)} className={selectClass}>
                        {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ref" className={label}>Transaction reference</label>
                      <input id="ref" maxLength={150} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className={selectClass} />
                      {errors.transaction_reference && <p className={fieldError}>{errors.transaction_reference}</p>}
                    </div>
                    <div>
                      <label htmlFor="notes" className={label}>Notes</label>
                      <textarea id="notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={selectClass} />
                      {errors.notes && <p className={fieldError}>{errors.notes}</p>}
                    </div>
                  </div>
                  <button type="submit" className={`${btnPrimary} mt-4 w-full`}>Review payment</button>
                </form>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
