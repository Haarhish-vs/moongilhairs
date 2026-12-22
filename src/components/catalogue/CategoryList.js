"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Gem } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { Skeleton } from "@/components/dashboard/parts";
import { card, PageHeader, ErrorBox } from "@/components/customers/ui";
import { unitLabel } from "@/lib/catalogue/units";

export default function CategoryList() {
  const [state, setState] = useState({ categories: null, error: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    apiFetch("/api/catalogue/categories")
      .then((d) => alive && setState({ categories: d.categories, error: "" }))
      .catch((e) => alive && setState({ categories: null, error: e.message }));
    return () => { alive = false; };
  }, [attempt]);

  const { categories, error } = state;
  const total = categories?.reduce((n, c) => n + c.activePriceCount, 0);

  return (
    <div>
      <PageHeader
        title="Price Catalogue"
        subtitle={categories ? `${categories.length} categories · ${total} active prices · USD` : " "}
      />
      {error ? (
        <ErrorBox message={error} onRetry={() => { setState({ categories: null, error: "" }); setAttempt((a) => a + 1); }} />
      ) : !categories ? (
        <ul className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <li key={i}><Skeleton className="h-36 w-full" /></li>)}</ul>
      ) : categories.length === 0 ? (
        <div className={`${card} p-8 text-center text-sm text-muted`}>No hair categories found.</div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {categories.map((c) => (
            <li key={c.id}>
              <Link href={`/catalogue/${c.id}`} className={`${card} block p-4 active:bg-cream`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 rounded-full bg-champagne/60 p-2 text-gold-deep"><Gem size={18} /></span>
                    <div className="min-w-0">
                      <h3 className="text-xl font-semibold leading-snug text-ink">{c.name}</h3>
                      <p className="text-sm text-muted">
                        {c.activePriceCount} active {c.activePriceCount === 1 ? "price" : "prices"}
                        {c.units.length > 0 && <> · {c.units.map(unitLabel).join(", ")}</>}
                      </p>
                    </div>
                  </div>
                </div>
                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Available subtypes">
                  {c.subtypes.map((s) => (
                    <li key={s} className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs text-ink/80">{s}</li>
                  ))}
                </ul>
                <p className="mt-3 flex items-center justify-end gap-0.5 border-t border-line pt-3 text-sm font-semibold text-gold-deep">
                  View Prices<ChevronRight size={16} />
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
