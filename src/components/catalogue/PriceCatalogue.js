"use client";

import { useEffect, useState } from "react";
import { Pencil, Search } from "lucide-react";
import { formatUSD } from "@/lib/format";
import { unitLabel } from "@/lib/catalogue/units";
import { apiFetch } from "@/lib/customers/client";
import { Skeleton } from "@/components/dashboard/parts";
import { card, PageHeader, ErrorBox, Banner } from "@/components/customers/ui";
import EditPriceSheet from "./EditPriceSheet";

const select =
  "rounded-xl border border-line bg-ivory px-3 py-2.5 text-sm text-ink outline-none focus:border-gold-deep";

function Status({ active }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${active ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600"}`}>
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export default function PriceCatalogue({ categoryId }) {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [subtype, setSubtype] = useState("");
  const [length, setLength] = useState("");
  const [status, setStatus] = useState("all");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(null);
  const [banner, setBanner] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 250);
    return () => clearTimeout(t);
  }, [input]);

  // Filtering is done by the API; this effect refetches whenever a filter changes.
  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ status, ...(q && { q }), ...(subtype && { subtype }), ...(length && { length }) });
    apiFetch(`/api/catalogue/categories/${categoryId}/prices?${qs}`, { signal: ctrl.signal })
      .then((d) => { setData(d); setError(null); })
      .catch((e) => e.name !== "AbortError" && setError({ message: e.message, notFound: e.status === 404 }));
    return () => ctrl.abort();
  }, [categoryId, q, subtype, length, status, attempt]);

  const onSaved = (updated) => {
    setEditing(null);
    setBanner(`Saved: ${updated.subtype} ${updated.length}" is now ${formatUSD(updated.priceUsd)}${updated.isActive ? "" : " (inactive)"}.`);
    setAttempt((a) => a + 1); // refetch so filters/status stay consistent
  };

  if (error?.notFound) {
    return <div className={`${card} p-8 text-center`}><p className="text-xl font-semibold text-ink">Category not found</p></div>;
  }

  const prices = data?.prices ?? [];
  const filtersActive = !!(q || subtype || length || status !== "all");

  return (
    <div>
      <PageHeader
        title={data?.category.name ?? " "}
        back={{ href: "/catalogue", label: "Catalogue" }}
        subtitle={data ? `${prices.length} of ${data.total} prices · USD` : " "}
      />
      {banner && <Banner onClose={() => setBanner("")}>{banner}</Banner>}

      <div className="mb-4 space-y-2">
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search subtype, length or price"
            aria-label="Search prices"
            className="w-full rounded-xl border border-line bg-ivory py-3 pl-10 pr-4 text-base text-ink outline-none placeholder:text-muted/70 focus:border-gold-deep"
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <select aria-label="Filter by subtype" value={subtype} onChange={(e) => setSubtype(e.target.value)} className={select}>
            <option value="">All subtypes</option>
            {data?.facets.subtypes.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Filter by length" value={length} onChange={(e) => setLength(e.target.value)} className={select}>
            <option value="">All lengths</option>
            {data?.facets.lengths.map((l) => <option key={l} value={l}>{l}&quot;</option>)}
          </select>
          <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className={select}>
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>

      {error ? (
        <ErrorBox message={error.message} onRetry={() => { setError(null); setAttempt((a) => a + 1); }} />
      ) : !data ? (
        <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : prices.length === 0 ? (
        <div className={`${card} p-8 text-center text-sm text-muted`}>
          {filtersActive ? "No prices match your filters." : "No prices in this category."}
          {filtersActive && (
            <div><button className="mt-3 font-semibold text-gold-deep" onClick={() => { setInput(""); setQ(""); setSubtype(""); setLength(""); setStatus("all"); }}>Clear filters</button></div>
          )}
        </div>
      ) : (
        <>
          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden">
            {prices.map((p) => (
              <li key={p.id} className={`${card} flex items-center justify-between gap-3 p-4 ${p.isActive ? "" : "opacity-60"}`}>
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{p.subtype}</p>
                  <p className="text-sm text-muted">{p.length}&quot; · {unitLabel(p.unit)}</p>
                  <div className="mt-1"><Status active={p.isActive} /></div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <p className="text-xl font-semibold text-gold-deep">{formatUSD(p.priceUsd)}</p>
                  <button onClick={() => setEditing(p)} aria-label={`Edit ${p.subtype} ${p.length} price`} className="rounded-xl border border-line p-2.5 text-ink"><Pencil size={16} /></button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className={`${card} hidden overflow-hidden md:block`}>
            <table className="w-full text-left text-sm">
              <thead className="bg-gold-deep text-ivory">
                <tr>
                  <th className="px-4 py-3 font-semibold">Subtype</th>
                  <th className="px-4 py-3 font-semibold">Length</th>
                  <th className="px-4 py-3 font-semibold">Unit</th>
                  <th className="px-4 py-3 text-right font-semibold">Price (USD)</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3"><span className="sr-only">Edit</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {prices.map((p) => (
                  <tr key={p.id} className={p.isActive ? "" : "bg-cream/70 text-ink/60"}>
                    <td className="px-4 py-3 font-medium">{p.subtype}</td>
                    <td className="px-4 py-3">{p.length}&quot;</td>
                    <td className="px-4 py-3">{unitLabel(p.unit)}</td>
                    <td className="px-4 py-3 text-right text-base font-semibold text-gold-deep">{formatUSD(p.priceUsd)}</td>
                    <td className="px-4 py-3"><Status active={p.isActive} /></td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setEditing(p)} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 font-medium text-ink hover:bg-cream"><Pencil size={14} />Edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <EditPriceSheet price={editing} categoryName={data.category.name} onClose={() => setEditing(null)} onSaved={onSaved} />
      )}
    </div>
  );
}
