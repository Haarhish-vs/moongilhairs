"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, UserPlus, Phone, Mail, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { btnSecondary } from "@/components/customers/ui";
import { selectClass } from "./PriceSelector";

/** Search existing customers (name / phone / email) and pick one. Never creates customers. */
export default function CustomerPicker({ customer, onSelect, error }) {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [state, setState] = useState({ customers: [], key: null, error: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 250);
    return () => clearTimeout(t);
  }, [input]);

  useEffect(() => {
    if (customer) return;
    const ctrl = new AbortController();
    apiFetch(`/api/orders/customers?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
      .then((d) => setState({ customers: d.customers, key: `${q}|${attempt}`, error: "" }))
      .catch((e) => e.name !== "AbortError" && setState({ customers: [], key: `${q}|${attempt}`, error: e.message }));
    return () => ctrl.abort();
  }, [q, customer, attempt]);

  const loading = state.key !== `${q}|${attempt}`;

  if (customer) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-xl border border-gold-deep bg-champagne/30 p-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-ink">{customer.name}</p>
          <p className="flex items-center gap-2 text-sm text-ink/80"><Phone size={14} className="text-gold-deep" />{customer.phone}</p>
          {customer.email && <p className="flex items-center gap-2 truncate text-sm text-ink/80"><Mail size={14} className="text-gold-deep" />{customer.email}</p>}
        </div>
        <button type="button" onClick={() => { onSelect(null); setInput(""); setQ(""); }} className={`${btnSecondary} !px-3 !py-1.5`}>Change</button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search name, phone or email"
          aria-label="Search customers"
          className={`${selectClass} pl-10`}
          aria-invalid={!!error}
        />
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}

      <div className="mt-2">
        {loading ? (
          <p className="rounded-xl bg-cream px-3 py-4 text-center text-sm text-muted">Loading customers…</p>
        ) : state.error ? (
          <p className="text-sm text-red-700">{state.error}</p>
        ) : state.customers.length === 0 ? (
          <p className="rounded-xl bg-cream px-3 py-4 text-center text-sm text-muted">{q ? "No customers match your search." : "No customers yet."}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line" role="listbox" aria-label="Customers">
            {state.customers.map((c) => (
              <li key={c.id}>
                <button type="button" role="option" aria-selected="false" onClick={() => onSelect(c)} className="block w-full px-3 py-2.5 text-left active:bg-cream">
                  <span className="block font-medium text-ink">{c.name}</span>
                  <span className="block text-sm text-muted">{c.phone}{c.email ? ` · ${c.email}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/customers/new" target="_blank" rel="noopener" className={`${btnSecondary} !px-3 !py-1.5`}><UserPlus size={14} />Add Customer</Link>
        <button type="button" onClick={() => setAttempt((a) => a + 1)} className={`${btnSecondary} !px-3 !py-1.5`}><RefreshCw size={14} />Refresh list</button>
      </div>
      <p className="mt-1 text-xs text-muted">Adding a customer opens in a new tab so this order isn’t lost. Come back and refresh the list.</p>
    </div>
  );
}
