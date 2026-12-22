"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search, Phone, ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { formatDate, formatUSD } from "@/lib/format";
import { apiFetch } from "@/lib/customers/client";
import { card, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import { Skeleton, StatusBadge } from "@/components/dashboard/parts";
import { selectClass } from "@/components/orders/PriceSelector";

const PAGE_SIZE = 20;
const STATUS_OPTIONS = [["paid", "Paid"], ["partially_paid", "Partially paid"], ["unpaid", "Unpaid"]];

function Summary({ s }) {
  const cells = [["Invoiced", s.invoiced], ["Received", s.received], ["Outstanding", s.outstanding]];
  return (
    <div className="mb-4 grid grid-cols-3 gap-2">
      {cells.map(([label, value]) => (
        <div key={label} className={`${card} p-3`}>
          <p className="text-xs text-muted">{label}</p>
          <p className="truncate text-base font-semibold text-ink sm:text-lg">{formatUSD(value)}</p>
        </div>
      ))}
    </div>
  );
}

export default function InvoiceList() {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [view, setView] = useState("active");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const abort = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ((prev) => {
        if (prev !== input.trim()) setPage(1);
        return input.trim();
      });
    }, 300);
    return () => clearTimeout(t);
  }, [input]);

  const load = useCallback(async () => {
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sort, view });
      if (q) qs.set("q", q);
      if (status && view === "active") qs.set("status", status);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      setData(await apiFetch(`/api/invoices?${qs}`, { signal: ctrl.signal }));
      setError("");
    } catch (e) {
      if (e.name === "AbortError") return;
      setError(e.message);
    }
    if (abort.current === ctrl) setLoading(false);
  }, [q, status, from, to, sort, page, view]);

  useEffect(() => { load(); }, [load]);

  const change = (setter) => (e) => { setter(e.target.value); setPage(1); setLoading(true); };
  const reload = () => { setLoading(true); setError(""); load(); };
  const switchView = (v) => { setView(v); setStatus(""); setPage(1); setLoading(true); };
  const filtered = !!(q || status || from || to);
  const dateError = from && to && from > to ? "The start date must not be after the end date." : "";
  const total = data?.total;

  return (
    <div>
      <PageHeader
        title="Invoices"
        action={<Link href="/payments" className={btnSecondary}>Payments</Link>}
        subtitle={total === undefined ? " " : `${total} ${view === "cancelled" ? "cancelled" : filtered ? "matching" : total === 1 ? "invoice" : "invoices"}`}
      />

      <div role="tablist" aria-label="Invoice view" className="mb-3 grid grid-cols-2 rounded-xl border border-line bg-cream p-1 text-sm font-semibold">
        {[["active", "Active"], ["cancelled", "Cancelled"]].map(([v, label]) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => switchView(v)} className={`rounded-lg py-2 ${view === v ? "bg-ivory text-gold-deep shadow-sm" : "text-muted"}`}>{label}</button>
        ))}
      </div>

      <div className="relative mb-3">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" value={input} onChange={(e) => { setInput(e.target.value); setLoading(true); }} placeholder="Search invoice number or customer name" aria-label="Search invoices" className={`${selectClass} py-3 pl-10`} />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <select aria-label="Status" value={status} disabled={view === "cancelled"} onChange={change(setStatus)} className={selectClass}>
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={change(setSort)} className={selectClass}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <label className="text-xs text-muted">From
          <input type="date" aria-label="From date" value={from} onChange={change(setFrom)} className={`${selectClass} mt-0.5`} />
        </label>
        <label className="text-xs text-muted">To
          <input type="date" aria-label="To date" value={to} onChange={change(setTo)} className={`${selectClass} mt-0.5`} />
        </label>
      </div>
      {dateError && <p role="alert" className="mb-3 text-sm text-red-700">{dateError}</p>}

      {data?.summary && !error && <Summary s={data.summary} />}

      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <ul className="space-y-3">{[0, 1, 2, 3].map((i) => <li key={i}><Skeleton className="h-28 w-full" /></li>)}</ul>
      ) : data.invoices.length === 0 ? (
        <div className={`${card} flex flex-col items-center gap-3 p-8 text-center`}>
          <FileText size={32} className="text-gold-deep" />
          <p className="text-lg font-semibold text-ink">{filtered ? "No invoices match your filters" : view === "cancelled" ? "No cancelled invoices" : "No invoices yet"}</p>
          <p className="text-sm text-muted">{filtered ? "Try a different search, status or date range." : view === "cancelled" ? "Cancelled invoices will appear here." : "An invoice is created automatically with every new order."}</p>
          {filtered && <button type="button" className={btnSecondary} onClick={() => { setInput(""); setQ(""); setStatus(""); setFrom(""); setTo(""); setPage(1); }}>Clear filters</button>}
        </div>
      ) : (
        <>
          <ul className={`grid gap-3 md:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
            {data.invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/invoices/${i.id}`} className={`${card} block p-4 active:bg-cream`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-semibold text-ink">{i.invoiceNumber}</p>
                      <p className="truncate text-sm text-ink/80">{i.customer?.name ?? "Unknown customer"}</p>
                      {i.customer?.phone && <p className="flex items-center gap-1.5 text-xs text-muted"><Phone size={12} />{i.customer.phone}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusBadge status={i.status} />
                      <p className="mt-1 text-xs text-muted">{formatDate(i.issueDate)}</p>
                      <p className="text-xs text-muted">Due {formatDate(i.dueDate)}</p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
                    <div><p className="text-xs text-muted">Total</p><p className="font-semibold text-ink">{formatUSD(i.total)}</p></div>
                    <div><p className="text-xs text-muted">Paid</p><p className="font-medium text-ink">{formatUSD(i.paid)}</p></div>
                    <div className="text-right"><p className="text-xs text-muted">Balance</p><p className={`font-semibold ${i.balance > 0 ? "text-gold-deep" : "text-emerald-700"}`}>{formatUSD(i.balance)}</p></div>
                  </div>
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
