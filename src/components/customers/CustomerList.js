"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, UserPlus, Pencil, Eye, ChevronLeft, ChevronRight, Phone, Mail } from "lucide-react";
import { formatTimestamp } from "@/lib/format";
import { apiFetch } from "@/lib/customers/client";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "./ui";
import { Skeleton } from "@/components/dashboard/parts";
import FlashBanner from "@/components/common/FlashBanner";

const PAGE_SIZE = 20;

export default function CustomerList() {
  const params = useSearchParams();
  const [input, setInput] = useState(params.get("q") ?? "");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [page, setPage] = useState(Math.max(1, Number(params.get("page")) || 1));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const abort = useRef(null);

  // Debounce typing; a new search always returns to page 1.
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
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), ...(q ? { q } : {}) });
      const res = await apiFetch(`/api/customers?${qs}`, { signal: ctrl.signal });
      setData(res);
      setError("");
      window.history.replaceState(null, "", q || page > 1 ? `?${new URLSearchParams({ ...(q ? { q } : {}), ...(page > 1 ? { page: String(page) } : {}) })}` : window.location.pathname);
    } catch (e) {
      if (e.name === "AbortError") return;
      setError(e.message);
    }
    if (abort.current === ctrl) setLoading(false);
  }, [q, page]);

  useEffect(() => { load(); }, [load]);

  const reload = () => { setLoading(true); setError(""); load(); };
  const changePage = (p) => { setLoading(true); setPage(p); };

  const total = data?.total;
  const searching = !!q;

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={total === undefined ? " " : searching ? `${total} matching` : `${total} ${total === 1 ? "customer" : "customers"}`}
        action={<Link href="/customers/new" className={btnPrimary}><UserPlus size={16} />Add</Link>}
      />
      <FlashBanner />

      <div className="relative mb-4">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={input}
          onChange={(e) => { setInput(e.target.value); setLoading(true); }}
          placeholder="Search name, phone or email"
          aria-label="Search customers"
          className="w-full rounded-xl border border-line bg-ivory py-3 pl-10 pr-4 text-base text-ink outline-none placeholder:text-muted/70 focus:border-gold-deep"
        />
      </div>

      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <ul className="space-y-3">{[0, 1, 2, 3].map((i) => <li key={i}><Skeleton className="h-24 w-full" /></li>)}</ul>
      ) : data.customers.length === 0 ? (
        <div className={`${card} flex flex-col items-center gap-3 p-8 text-center`}>
          <p className="text-lg font-semibold text-ink">{searching ? "No customers match your search" : "No customers yet"}</p>
          <p className="text-sm text-muted">{searching ? "Try a different name, phone number or email." : "Add your first customer to get started."}</p>
          <Link href="/customers/new" className={btnPrimary}><UserPlus size={16} />Add Customer</Link>
        </div>
      ) : (
        <>
          <ul className={`grid gap-3 md:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
            {data.customers.map((c) => (
              <li key={c.id} className={`${card} p-4`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-lg font-semibold text-ink">{c.name}</p>
                    <p className="mt-1 flex items-center gap-2 text-sm text-ink/80"><Phone size={14} className="shrink-0 text-gold-deep" />{c.phone}</p>
                    {c.email && <p className="flex items-center gap-2 truncate text-sm text-ink/80"><Mail size={14} className="shrink-0 text-gold-deep" /><span className="truncate">{c.email}</span></p>}
                    <p className="mt-1 text-xs text-muted">Added {formatTimestamp(c.created_at)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2">
                    <Link href={`/customers/${c.id}`} className={`${btnPrimary} !px-3 !py-1.5`}><Eye size={14} />View</Link>
                    <Link href={`/customers/${c.id}/edit`} className={`${btnSecondary} !px-3 !py-1.5`}><Pencil size={14} />Edit</Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {data.totalPages > 1 && (
            <nav aria-label="Pagination" className="mt-5 flex items-center justify-between">
              <button disabled={page <= 1 || loading} onClick={() => changePage(page - 1)} className={btnSecondary}><ChevronLeft size={16} />Prev</button>
              <span className="text-sm text-muted">Page {data.page} of {data.totalPages}</span>
              <button disabled={page >= data.totalPages || loading} onClick={() => changePage(page + 1)} className={btnSecondary}>Next<ChevronRight size={16} /></button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
