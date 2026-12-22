"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search, Plus, Phone, ChevronLeft, ChevronRight, Package } from "lucide-react";
import { formatDate, formatUSD } from "@/lib/format";
import { apiFetch } from "@/lib/customers/client";
import { ORDER_STATUSES, STATUS_LABEL } from "@/lib/orders/status";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import { Skeleton, StatusBadge } from "@/components/dashboard/parts";
import { selectClass } from "./PriceSelector";
import FlashBanner from "@/components/common/FlashBanner";

const PAGE_SIZE = 20;

export default function OrderList() {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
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
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sort });
      if (q) qs.set("q", q);
      if (status) qs.set("status", status);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      setData(await apiFetch(`/api/orders?${qs}`, { signal: ctrl.signal }));
      setError("");
    } catch (e) {
      if (e.name === "AbortError") return;
      setError(e.message);
    }
    if (abort.current === ctrl) setLoading(false);
  }, [q, status, from, to, sort, page]);

  useEffect(() => { load(); }, [load]);

  const change = (setter) => (e) => { setter(e.target.value); setPage(1); setLoading(true); };
  const reload = () => { setLoading(true); setError(""); load(); };
  const filtered = !!(q || status || from || to);
  const dateError = from && to && from > to ? "The start date must not be after the end date." : "";
  const total = data?.total;

  return (
    <div>
      <PageHeader
        title="Orders"
        subtitle={total === undefined ? " " : filtered ? `${total} matching` : `${total} ${total === 1 ? "order" : "orders"}`}
        action={<Link href="/orders/new" className={btnPrimary}><Plus size={16} />New</Link>}
      />
      <FlashBanner />

      <div className="relative mb-3">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={input}
          onChange={(e) => { setInput(e.target.value); setLoading(true); }}
          placeholder="Search order number, customer name or phone"
          aria-label="Search orders"
          className={`${selectClass} py-3 pl-10`}
        />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <select aria-label="Status" value={status} onChange={change(setStatus)} className={selectClass}>
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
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

      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <ul className="space-y-3">{[0, 1, 2, 3].map((i) => <li key={i}><Skeleton className="h-28 w-full" /></li>)}</ul>
      ) : data.orders.length === 0 ? (
        <div className={`${card} flex flex-col items-center gap-3 p-8 text-center`}>
          <Package size={32} className="text-gold-deep" />
          <p className="text-lg font-semibold text-ink">{filtered ? "No orders match your filters" : "No orders yet"}</p>
          <p className="text-sm text-muted">{filtered ? "Try a different search, status or date range." : "Create your first order to see it here."}</p>
          {filtered ? (
            <button type="button" className={btnSecondary} onClick={() => { setInput(""); setQ(""); setStatus(""); setFrom(""); setTo(""); setPage(1); }}>Clear filters</button>
          ) : (
            <Link href="/orders/new" className={btnPrimary}><Plus size={16} />Create Order</Link>
          )}
        </div>
      ) : (
        <>
          <ul className={`grid gap-3 md:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
            {data.orders.map((o) => (
              <li key={o.id}>
                <Link href={`/orders/${o.id}`} className={`${card} block p-4 active:bg-cream`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-semibold text-ink">{o.orderNumber}</p>
                      <p className="truncate text-sm text-ink/80">{o.customer?.name ?? "Unknown customer"}</p>
                      {o.customer?.phone && <p className="flex items-center gap-1.5 text-xs text-muted"><Phone size={12} />{o.customer.phone}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusBadge status={o.status} />
                      <p className="mt-1 text-xs text-muted">{formatDate(o.orderDate)}</p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
                    <div><p className="text-xs text-muted">Items</p><p className="font-medium text-ink">{o.itemCount}</p></div>
                    {o.invoice ? (
                      <>
                        <div><p className="text-xs text-muted">Total</p><p className="font-semibold text-ink">{formatUSD(o.invoice.total)}</p></div>
                        <div className="text-right"><p className="text-xs text-muted">Balance</p><p className={`font-semibold ${o.invoice.balance > 0 ? "text-gold-deep" : "text-emerald-700"}`}>{formatUSD(o.invoice.balance)}</p></div>
                        <p className="col-span-3 -mt-1 text-xs text-muted">Paid {formatUSD(o.invoice.paid)}</p>
                      </>
                    ) : (
                      <p className="col-span-2 self-end text-right text-xs text-muted/80">No invoice</p>
                    )}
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
