"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Plus } from "lucide-react";
import { formatUSD, todayYMD } from "@/lib/format";
import { apiFetch, ApiRequestError } from "@/lib/customers/client";
import { parseMoneyCents, parseQuantity, orderTotals } from "@/lib/orders/money";
import { Skeleton } from "@/components/dashboard/parts";
import { card, btnPrimary, btnSecondary, PageHeader, ErrorBox } from "@/components/customers/ui";
import CustomerPicker from "./CustomerPicker";
import OrderItemForm from "./OrderItemForm";
import OrderSummary from "./OrderSummary";
import { resolveEntry, selectClass } from "./PriceSelector";

let keyCounter = 0;
const newItem = () => ({ key: `i${++keyCounter}`, categoryId: "", unit: "", style: "", length: "", qty: "" });

function Step({ n, title, children }) {
  return (
    <section className={`${card} p-4`}>
      <h3 className="mb-3 flex items-center gap-2 text-xl font-semibold text-ink">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold-deep text-sm font-semibold text-ivory">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export default function OrderForm() {
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const [customer, setCustomer] = useState(null);
  const [orderDate, setOrderDate] = useState(todayYMD);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState(() => [newItem()]);
  const [shipping, setShipping] = useState("");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState("");

  const [errors, setErrors] = useState({ items: {} });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const busy = useRef(false);
  const idempotencyKey = useRef(crypto.randomUUID());

  useEffect(() => {
    let alive = true;
    apiFetch("/api/orders/price-options")
      .then((d) => alive && (setOptions(d.categories), setOptionsError("")))
      .catch((e) => alive && setOptionsError(e.message));
    return () => { alive = false; };
  }, [attempt]);

  // ---- live calculation (exact integer cents; the server recalculates everything on save) ----
  const calc = useMemo(() => {
    const priced = [];
    items.forEach((it) => {
      const entry = options ? resolveEntry(options, it) : null;
      const q = entry ? parseQuantity(entry.unit, it.qty) : null;
      if (entry && q?.milli) priced.push({ qtyMilli: q.milli, priceCents: Math.round(entry.priceUsd * 100) });
    });
    const shippingCents = parseMoneyCents(shipping.trim() === "" ? "0" : shipping);
    const paidCents = parseMoneyCents(paid.trim() === "" ? "0" : paid);
    return { totals: orderTotals(priced, shippingCents ?? 0, paidCents ?? 0), shippingCents, paidCents, pricedCount: priced.length };
  }, [items, options, shipping, paid]);

  const updateItem = (key, patch) => setItems((arr) => arr.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  function validate() {
    const e = { items: {} };
    if (!customer) e.customer = "Select a customer";
    items.forEach((it) => {
      const entry = resolveEntry(options, it);
      if (!entry) e.items[it.key] = { item: "Select a category, unit, style and length with an available price." };
      else {
        const q = parseQuantity(entry.unit, it.qty);
        if (q.error) e.items[it.key] = { quantity: q.error };
      }
    });
    if (calc.shippingCents === null) e.shipping = "Enter a valid USD amount with up to 2 decimals";
    if (calc.paidCents === null) e.paid = "Enter a valid USD amount with up to 2 decimals";
    else if (calc.paidCents > calc.totals.total) e.paid = "The initial payment cannot exceed the order total";
    return e;
  }

  async function save() {
    if (busy.current) return;
    const e = validate();
    setErrors(e);
    if (e.customer || e.shipping || e.paid || Object.keys(e.items).length) return;

    busy.current = true;
    setSaving(true);
    try {
      const body = {
        customer_id: customer.id,
        order_date: orderDate,
        notes: notes.trim() || null,
        shipping_usd: (calc.shippingCents / 100).toFixed(2),
        initial_payment: calc.paidCents > 0 ? { amount_usd: (calc.paidCents / 100).toFixed(2), method: method.trim() || null } : null,
        items: items.map((it) => ({ category_id: it.categoryId, unit: it.unit, style: it.style, length: it.length, quantity: it.qty.trim() })),
      };
      const res = await apiFetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey.current },
        body: JSON.stringify(body),
      });
      setSaved(res);
    } catch (err) {
      const next = { items: {} };
      const f = err instanceof ApiRequestError ? err.fields ?? {} : {};
      if (f.customer_id) next.customer = f.customer_id;
      if (f.shipping_usd) next.shipping = f.shipping_usd;
      if (f.initial_payment) next.paid = f.initial_payment;
      for (const [k, msg] of Object.entries(f)) {
        const m = /^items\.(\d+)(?:\.(quantity))?$/.exec(k);
        if (m && items[Number(m[1])]) next.items[items[Number(m[1])].key] = m[2] ? { quantity: msg } : { item: msg };
      }
      next.form = f.items ? String(f.items) : err.message;
      setErrors(next);
      busy.current = false;
      setSaving(false);
      if (err.code === "VALIDATION_ERROR" && f.items) setAttempt((a) => a + 1); // prices may have changed: reload options
    }
  }

  function reset() {
    setSaved(null);
    setCustomer(null);
    setOrderDate(todayYMD());
    setNotes("");
    setItems([newItem()]);
    setShipping("");
    setPaid("");
    setMethod("");
    setErrors({ items: {} });
    idempotencyKey.current = crypto.randomUUID(); // a new order is a new submission
    busy.current = false;
    setSaving(false);
  }

  if (saved) {
    return (
      <div className={`${card} mx-auto max-w-lg p-6 text-center`}>
        <CheckCircle2 size={44} className="mx-auto text-emerald-600" />
        <h2 className="mt-2 text-3xl font-semibold text-ink">Order Created</h2>
        <dl className="mt-4 divide-y divide-line text-left">
          {[
            ["Order number", saved.order.orderNumber],
            ["Customer", saved.customer.name],
            ["Total", formatUSD(saved.invoice.total)],
            ["Amount paid", formatUSD(saved.invoice.paid)],
            ["Balance due", formatUSD(saved.invoice.balance)],
            ["Invoice", `${saved.invoice.invoiceNumber} · ${saved.invoice.status.replace("_", " ")}`],
            ["Order status", saved.order.status],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 py-2.5">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-right font-semibold capitalize text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link href={`/orders/${saved.order.id}`} className={btnPrimary}>View Order</Link>
          <button type="button" onClick={reset} className={btnSecondary}>Create Another Order</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="New Order" back={{ href: "/dashboard", label: "Dashboard" }} subtitle="All amounts in USD" />

      {optionsError ? (
        <ErrorBox message={optionsError} onRetry={() => { setOptionsError(""); setAttempt((a) => a + 1); }} />
      ) : !options ? (
        <div className="space-y-3"><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-4">
            <Step n={1} title="Customer">
              <CustomerPicker customer={customer} onSelect={(c) => { setCustomer(c); setErrors((x) => ({ ...x, customer: undefined })); }} error={errors.customer} />
            </Step>

            <Step n={2} title="Order details">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="order_date" className="mb-1 block text-xs font-medium text-muted">Order date</label>
                  <input id="order_date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className={selectClass} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Status</label>
                  <p className={`${selectClass} bg-cream capitalize`}>pending</p>
                </div>
              </div>
              <p className="mt-1 text-xs text-muted">The order number is generated automatically when you save.</p>
              <label htmlFor="notes" className="mb-1 mt-3 block text-xs font-medium text-muted">Order notes (optional)</label>
              <textarea id="notes" rows={2} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className={selectClass} />
            </Step>

            <Step n={3} title="Hair items">
              <ul className="space-y-3">
                {items.map((it, idx) => (
                  <OrderItemForm
                    key={it.key}
                    index={idx}
                    item={it}
                    options={options}
                    error={errors.items?.[it.key]}
                    canRemove={items.length > 1}
                    onChange={(patch) => updateItem(it.key, patch)}
                    onRemove={() => setItems((arr) => arr.filter((x) => x.key !== it.key))}
                  />
                ))}
              </ul>
              <button type="button" onClick={() => setItems((arr) => [...arr, newItem()])} className={`${btnSecondary} mt-3 w-full`}>
                <Plus size={16} />Add another item
              </button>
            </Step>
          </div>

          <div>
            <OrderSummary
              totals={calc.totals}
              itemCount={items.length}
              shipping={shipping}
              setShipping={setShipping}
              paid={paid}
              setPaid={setPaid}
              method={method}
              setMethod={setMethod}
              errors={errors}
              saving={saving}
              onSave={save}
            />
          </div>
        </div>
      )}
    </div>
  );
}
