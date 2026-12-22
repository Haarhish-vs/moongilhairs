"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search, ChevronLeft, ChevronRight, Plus, Wallet } from "lucide-react";
import { formatDate, formatUSD } from "@/lib/format";
import { apiFetch } from "@/lib/customers/client";
import { PAYMENT_METHODS, NO_METHOD } from "@/lib/payments/schema";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import { Skeleton } from "@/components/dashboard/parts";
import { selectClass } from "@/components/orders/PriceSelector";
import FlashBanner from "@/components/common/FlashBanner";

const PAGE_SIZE = 20;

function Summary({ s, error, onRetry }) {
  if (error) return <div className="mb-4"><ErrorBox message={error} onRetry={onRetry} /></div>;
  const cells = s ? [["Total received", s.total], ["Received today", s.today], ["This month", s.month]] : [];
  return (
    <div className="mb-4 grid grid-cols-3 gap-2">
      {s ? cells.map(([l, v]) => (
        <div key={l} className={`${card} p-3`}>
          <p className="text-xs text-muted">{l}</p>
          <p className="truncate text-base font-semibold text-ink sm:text-lg">{formatUSD(v.amount)}</p>
          <p className="text-[11px] text-muted">{v.count} {v.count === 1 ? "payment" : "payments"}</p>
        </div>
      )) : [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
    </div>
  );
}

export default function PaymentList() {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [method, setMethod] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const abort = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setQ((prev) => { if (prev !== input.trim()) setPage(1); return input.trim(); }), 300);
    return () => clearTimeout(t);
  }, [input]);

  const loadSummary = useCallback(() => {
    apiFetch("/api/payments/summary")
      .then((d) => { setSummary(d); setSummaryError(""); })
      .catch((e) => setSummaryError(e.message));
  }, []);
  useEffect(() => { loadSummary(); }, [loadSummary]);

  const load = useCallback(async () => {
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sort });
      if (q) qs.set("q", q);
      if (method) qs.set("method", method);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      setData(await apiFetch(`/api/payments?${qs}`, { signal: ctrl.signal }));
      setError("");
    } catch (e) {
      if (e.name === "AbortError") return;
      setError(e.message);
    }
    if (abort.current === ctrl) setLoading(false);
  }, [q, method, from, to, sort, page]);
  useEffect(() => { load(); }, [load]);

  const change = (setter) => (e) => { setter(e.target.value); setPage(1); setLoading(true); };
  const reload = () => { setLoading(true); setError(""); load(); loadSummary(); };
  const filtered = !!(q || method || from || to);
  const dateError = from && to && from > to ? "The start date must not be after the end date." : "";

  return (
    <div>
      <PageHeader
        title="Payments"
        subtitle={data ? `${data.total} ${filtered ? "matching" : data.total === 1 ? "payment" : "payments"}` : " "}
        action={<Link href="/payments/new" className={btnPrimary}><Plus size={16} />Record Payment</Link>}
      />
      <FlashBanner />
      <Summary s={summary} error={summaryError} onRetry={loadSummary} />

      <div className="relative mb-3">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" value={input} onChange={(e) => { setInput(e.target.value); setLoading(true); }} placeholder="Search customer, invoice number or reference" aria-label="Search payments" className={`${selectClass} py-3 pl-10`} />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <select aria-label="Payment method" value={method} onChange={change(setMethod)} className={selectClass}>
          <option value="">All methods</option>
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          <option value={NO_METHOD}>Not specified</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={change(setSort)} className={selectClass}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <label className="text-xs text-muted">From<input type="date" aria-label="From date" value={from} onChange={change(setFrom)} className={`${selectClass} mt-0.5`} /></label>
        <label className="text-xs text-muted">To<input type="date" aria-label="To date" value={to} onChange={change(setTo)} className={`${selectClass} mt-0.5`} /></label>
      </div>
      {dateError && <p role="alert" className="mb-3 text-sm text-red-700">{dateError}</p>}

      {error ? <ErrorBox message={error} onRetry={reload} />
      : loading && !data ? <ul className="space-y-3">{[0, 1, 2, 3].map((i) => <li key={i}><Skeleton className="h-24 w-full" /></li>)}</ul>
      : data.payments.length === 0 ? (
        <div className={`${card} flex flex-col items-center gap-3 p-8 text-center`}>
          <Wallet size={32} className="text-gold-deep" />
          <p className="text-lg font-semibold text-ink">{filtered ? "No payments match your filters" : "No payments yet"}</p>
          <p className="text-sm text-muted">{filtered ? "Try a different search, method or date range." : "Payments you record against invoices will appear here."}</p>
          {filtered ? <button type="button" className={btnSecondary} onClick={() => { setInput(""); setQ(""); setMethod(""); setFrom(""); setTo(""); setPage(1); }}>Clear filters</button>
            : <Link href="/payments/new" className={btnPrimary}>Record Payment</Link>}
        </div>
      ) : (
        <>
          <ul className={`grid gap-3 md:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
            {data.payments.map((p) => (
              <li key={p.id}>
                <Link href={`/payments/${p.id}`} className={`${card} block p-4 active:bg-cream`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-lg font-semibold text-ink">{formatUSD(p.amount)}</p>
                      <p className="truncate text-sm text-ink/80">{p.customer?.name ?? "Unknown customer"}</p>
                      <p className="text-xs text-muted">{p.invoice?.invoiceNumber}{p.invoice?.cancelled ? " · cancelled invoice" : ""}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs font-medium text-gold-deep">{p.reference}</p>
                      <p className="text-xs text-muted">{formatDate(p.date)}</p>
                      <p className="text-xs text-muted">{p.method || "Method not set"}</p>
                    </div>
                  </div>
                  {(p.transactionReference || p.notes) && (
                    <div className="mt-2 border-t border-line pt-2 text-xs text-muted">
                      {p.transactionReference && <p className="truncate">Ref: {p.transactionReference}</p>}
                      {p.notes && <p className="truncate">{p.notes}</p>}
                    </div>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {data.totalPages > 1 && (
            <nav aria-label="Pagination" className="mt-5 flex items-center justify-between">
              <button disabled={page <= 1 || loading} onClick={() => { setLoading(true); setPage(page - 1); }} className={btnSecondary}><ChevronLeft size={16} />Prev</button>
              <span className="text-sm text-muted">Page {data.page} of {data.totalPages}</span>
              <button disabled={page >= data.totalPages || loading} onClick={() => { setLoading(true); setPage(page + 1); }} className={btnSecondary}>Next<ChevronRight size={16} /></button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
