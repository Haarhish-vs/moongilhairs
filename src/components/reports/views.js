"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BarChart3, ShoppingBag, CreditCard, AlertCircle, Truck, Package, ChevronRight } from "lucide-react";
import { formatDate } from "@/lib/format";
import { card } from "@/components/customers/ui";
import { StatusBadge } from "@/components/dashboard/parts";
import {
  useRangeParams, useReport, ReportShell, Gate, Cards, Section, DataTable, Pager, TrendChart, Donut, colorize, SearchBox,
  ExportButtons, money, L, inputClass, label, COLORS,
} from "./shared";

const qsOf = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== undefined && v !== null)).toString();
function useDebounced(v, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
const SORT_OPTS = [["date_desc", "Newest first"], ["date_asc", "Oldest first"], ["total_desc", "Highest total"], ["total_asc", "Lowest total"]];
const SortSelect = ({ value, onChange, options = SORT_OPTS }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Sort" className={inputClass}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
);
const trendPoints = (t, key = "amount") => t.points.map((p) => ({ label: p.label, value: p[key], tip: `${p.count} ${p.count === 1 ? "record" : "records"}` }));
const customerLink = (r, name) => (r.customerId ? <L href={`/customers/${r.customerId}`}>{name ?? r.customerName ?? "—"}</L> : (name ?? r.customerName ?? "—"));
const Tools = ({ children }) => <div className="mb-3 flex flex-wrap items-center gap-2">{children}</div>;

/* ------------------------------------------------------------------------------------------------ hub */
const HUB = [
  ["/reports/sales", "Sales", "Invoiced sales, categories, customers", BarChart3],
  ["/reports/payments", "Payments", "Money received, methods, balances", CreditCard],
  ["/reports/outstanding", "Outstanding", "Unpaid and overdue invoices", AlertCircle],
  ["/reports/orders", "Orders", "Status, customers, order values", ShoppingBag],
  ["/reports/products", "Hair products", "Quantities and revenue by product", Package],
  ["/reports/shipments", "Shipments", "Couriers, delivery performance", Truck],
];

export function ReportsHub() {
  const { qs } = useRangeParams();
  const s = useReport("summary", qs);
  const c = s.data?.cards;
  const cards = c && [
    ["Total Orders", c.totalOrders.value, `By ${c.totalOrders.basis} · ${c.totalOrders.note}`],
    ["Total Sales", money(c.totalSales.value), `By ${c.totalSales.basis} · ${c.totalSales.note}`],
    ["Payments Received", money(c.paymentsReceived.value), `By ${c.paymentsReceived.basis} · ${c.paymentsReceived.note}`],
    ["Outstanding Amount", money(c.outstanding.value), `${c.outstanding.basis} · ${c.outstanding.note.replace(/ [\d.]+ USD overdue/, "")}`],
    ["Total Shipments", c.totalShipments.value, `By ${c.totalShipments.basis}`],
    ["Delivered Shipments", c.deliveredShipments.value, `By ${c.deliveredShipments.basis}`],
  ];
  return (
    <ReportShell title="Reports" back={null} basis="Every figure comes straight from your saved records" rangeText={s.data?.range.text} allowAll>
      <Gate state={s} skeleton={6}>
        {cards && <Cards items={cards} />}
        <p className="mb-4 text-xs text-muted">
          Sales are invoice totals (shipping included); payments are money actually recorded; outstanding is what is still owed on open invoices today.
          These are different measures and are never added together. Cancelled invoices are excluded from sales, payments and outstanding.
        </p>
      </Gate>
      <div className="grid gap-3 sm:grid-cols-2">
        {HUB.map(([href, title, text, Icon]) => (
          <Link key={href} href={`${href}?${qs}`} className={`${card} flex items-center gap-3 p-4`}>
            <Icon size={22} className="shrink-0 text-gold-deep" />
            <span className="min-w-0 flex-1"><span className="block font-medium text-ink">{title}</span><span className="block text-xs text-muted">{text}</span></span>
            <ChevronRight size={18} className="text-muted" />
          </Link>
        ))}
      </div>
    </ReportShell>
  );
}

/* ----------------------------------------------------------------------------------------------- sales */
export function SalesView() {
  const { qs } = useRangeParams();
  const [q, setQ] = useState(""); const [sort, setSort] = useState("date_desc"); const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const extra = qsOf({ q: dq, sort, page });
  const r = useReport("sales", qs, extra);
  const d = r.data?.report;
  return (
    <ReportShell title="Sales" basis="Based on invoice date · cancelled invoices and orders excluded" rangeText={r.data?.range.text} action={<ExportButtons report="sales" qs={qs} extra={qsOf({ q: dq, sort })} />}>
      <Gate state={r}>
        {d && (
          <>
            <Cards items={[["Orders", d.summary.orders], ["Total sales", money(d.summary.sales), "Invoice totals incl. shipping"], ["Shipping charges", money(d.summary.shipping)], ["Average order value", money(d.summary.averageOrderValue)]]} />
            <Section title="Sales over time" hint={`Invoice totals per ${d.byDate.granularity}`}><TrendChart points={trendPoints(d.byDate)} granularity={d.byDate.granularity} name="Sales" /></Section>
            <Section title="Sales by month"><TrendChart points={trendPoints(d.byMonth)} granularity="month" name="Monthly sales" /></Section>
            <Section title="Revenue by hair category" hint="Saved order-item line totals (shipping excluded)"><Donut slices={colorize(d.byCategory, "name", "value")} money /></Section>
            <Section title="Top-selling categories"><DataTable rows={d.topCategories} columns={[{ label: "Category", render: (x) => x.name }, { label: "Lines", right: true, render: (x) => x.lines }, { label: "Revenue", right: true, render: (x) => money(x.value) }, { label: "Share", right: true, render: (x) => `${x.share}%` }]} /></Section>
            <Section title="Top-selling lengths"><DataTable rows={d.topLengths} columns={[{ label: "Category", render: (x) => x.category }, { label: "Length", render: (x) => `${x.length}"` }, { label: "Quantity", right: true, render: (x) => x.quantityText }, { label: "Revenue", right: true, render: (x) => money(x.value) }]} /></Section>
            <Section title="Top-selling styles"><DataTable rows={d.topSubtypes} columns={[{ label: "Category", render: (x) => x.category }, { label: "Style", render: (x) => x.subtype }, { label: "Quantity", right: true, render: (x) => x.quantityText }, { label: "Revenue", right: true, render: (x) => money(x.value) }]} /></Section>
            <Section title="Sales by customer"><DataTable rows={d.byCustomer} columns={[{ label: "Customer", render: (x) => customerLink(x, x.name) }, { label: "Orders", right: true, render: (x) => x.orders }, { label: "Total", right: true, render: (x) => money(x.total) }]} /></Section>
          </>
        )}
        <Section title="Order records">
          <Tools><SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search invoice, order or customer" /><SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} /></Tools>
          {d && (
            <>
              <DataTable rows={d.list.rows} rowKey={(x) => x.invoiceId} empty="No sales match this period or search."
                columns={[{ label: "Invoice", render: (x) => <L href={`/invoices/${x.invoiceId}`}>{x.invoiceNumber}</L> }, { label: "Order", render: (x) => <L href={`/orders/${x.orderId}`}>{x.orderNumber}</L> }, { label: "Date", render: (x) => formatDate(x.issueDate) }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Shipping", right: true, render: (x) => money(x.shipping) }, { label: "Total", right: true, render: (x) => money(x.total) }]} />
              <Pager list={d.list} onPage={setPage} />
            </>
          )}
        </Section>
      </Gate>
    </ReportShell>
  );
}

/* -------------------------------------------------------------------------------------------- payments */
export function PaymentsView() {
  const { qs } = useRangeParams();
  const [q, setQ] = useState(""); const [method, setMethod] = useState(""); const [sort, setSort] = useState("date_desc"); const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const extra = qsOf({ q: dq, method, sort, page });
  const r = useReport("payments", qs, extra);
  const d = r.data?.report;
  return (
    <ReportShell title="Payments" basis="Based on payment date · money actually recorded, not invoice totals" rangeText={r.data?.range.text} action={<ExportButtons report="payments" qs={qs} extra={qsOf({ q: dq, method, sort })} />}>
      <Gate state={r}>
        {d && (
          <>
            <Cards items={[["Received (period)", money(d.summary.total), `${d.summary.count} payments`], ["Received today", money(d.summary.today.amount), `${d.summary.today.count} payments`], ["Received this month", money(d.summary.month.amount), `${d.summary.month.count} payments`], ["Average payment", money(d.summary.average)]]} />
            {d.summary.excludedCancelled.count > 0 && <p className="mb-3 text-xs text-muted">{d.summary.excludedCancelled.count} payments ({money(d.summary.excludedCancelled.amount)}) on cancelled invoices are not counted.</p>}
            <Section title="Payment collection trend"><TrendChart points={trendPoints(d.byDate)} granularity={d.byDate.granularity} name="Payments" /></Section>
            <Section title="Payment methods"><Donut slices={colorize(d.byMethod, "name", "amount")} money /></Section>
            <Section title="Payments by customer"><DataTable rows={d.byCustomer} columns={[{ label: "Customer", render: (x) => customerLink(x, x.name) }, { label: "Payments", right: true, render: (x) => x.count }, { label: "Received", right: true, render: (x) => money(x.amount) }]} /></Section>
            <Section title="Payments by invoice"><DataTable rows={d.byInvoice} rowKey={(x) => x.invoiceId} columns={[{ label: "Invoice", render: (x) => <L href={`/invoices/${x.invoiceId}`}>{x.invoiceNumber}</L> }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Payments", right: true, render: (x) => x.count }, { label: "Received (period)", right: true, render: (x) => money(x.received) }, { label: "Invoice balance", right: true, render: (x) => money(x.balance) }]} /></Section>
            <Section title="Partial payments" hint="Invoices that received money in this period and still have a balance"><DataTable rows={d.partial} rowKey={(x) => x.invoiceId} empty="No partly paid invoices in this period." columns={[{ label: "Invoice", render: (x) => <L href={`/invoices/${x.invoiceId}`}>{x.invoiceNumber}</L> }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Invoice total", right: true, render: (x) => money(x.invoiceTotal) }, { label: "Paid so far", right: true, render: (x) => money(x.invoicePaid) }, { label: "Balance", right: true, render: (x) => money(x.balance) }]} /></Section>
            <Section title="Outstanding invoice balances" hint={`${d.outstandingBalances.count} open invoices · ${money(d.outstandingBalances.total)} owed today (all time)`}>
              <DataTable rows={d.outstandingBalances.top} rowKey={(x) => x.id} empty="Nothing outstanding." columns={[{ label: "Invoice", render: (x) => <L href={`/invoices/${x.id}`}>{x.invoiceNumber}</L> }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Due", render: (x) => (x.dueDate ? formatDate(x.dueDate) : "—") }, { label: "Balance", right: true, render: (x) => money(x.balance) }]} />
              <p className="mt-2 text-sm"><L href="/reports/outstanding">Full outstanding report</L></p>
            </Section>
          </>
        )}
        <Section title="Payment records">
          <Tools>
            <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search invoice, customer or reference" />
            <select value={method} onChange={(e) => { setMethod(e.target.value); setPage(1); }} aria-label="Method" className={inputClass}><option value="">All methods</option>{(d?.byMethod ?? []).map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}</select>
            <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["date_desc", "Newest first"], ["date_asc", "Oldest first"], ["total_desc", "Largest amount"], ["total_asc", "Smallest amount"]]} />
          </Tools>
          {d && (
            <>
              <DataTable rows={d.list.rows} rowKey={(x) => x.id} empty="No payments match this period or search."
                columns={[{ label: "Payment", render: (x) => <L href={`/payments/${x.id}`}>{x.reference}</L> }, { label: "Date", render: (x) => formatDate(x.date) }, { label: "Invoice", render: (x) => <L href={`/invoices/${x.invoiceId}`}>{x.invoiceNumber}</L> }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Method", render: (x) => x.method ?? "—" }, { label: "Amount", right: true, render: (x) => money(x.amount) }]} />
              <Pager list={d.list} onPage={setPage} />
            </>
          )}
        </Section>
      </Gate>
    </ReportShell>
  );
}

/* ----------------------------------------------------------------------------------------- outstanding */
const OUT_FILTERS = [["", "All open & paid"], ["unpaid", "Unpaid"], ["partially_paid", "Partially paid"], ["paid", "Paid"], ["overdue", "Overdue"]];
export function OutstandingView() {
  const { qs } = useRangeParams();
  const [q, setQ] = useState(""); const [status, setStatus] = useState(""); const [sort, setSort] = useState("balance_desc"); const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const extra = qsOf({ q: dq, status, sort, page });
  const r = useReport("outstanding", "range=month", extra);
  const d = r.data?.report;
  return (
    <ReportShell title="Outstanding" basis="Invoice balances as of today · cancelled invoices excluded · overdue = past due date with a balance" noRange rangeText={null} action={<ExportButtons report="outstanding" qs="range=month" extra={qsOf({ q: dq, status, sort })} />}>
      <Gate state={r}>
        {d && (
          <Cards items={[["Total outstanding", money(d.summary.outstanding), `${d.summary.counts.unpaid + d.summary.counts.partially_paid} open invoices`], ["Overdue", money(d.summary.overdue), `${d.summary.counts.overdue} invoices`], ["Total invoiced", money(d.summary.invoiced)], ["Collected", money(d.summary.paid)]]} />
        )}
        <Tools>
          <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search invoice number or customer" />
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status" className={inputClass}>{OUT_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["balance_desc", "Largest balance"], ["balance_asc", "Smallest balance"], ["due_asc", "Due soonest"], ["due_desc", "Due latest"], ["date_desc", "Newest first"], ["date_asc", "Oldest first"]]} />
        </Tools>
        {d && (
          <Section title="Invoices">
            <DataTable rows={d.list.rows} rowKey={(x) => x.id} empty="No invoices match these filters."
              columns={[{ label: "Invoice", render: (x) => <L href={`/invoices/${x.id}`}>{x.invoiceNumber}</L> }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Invoice date", render: (x) => formatDate(x.issueDate) }, { label: "Due date", render: (x) => (x.dueDate ? formatDate(x.dueDate) : "—") }, { label: "Total", right: true, render: (x) => money(x.total) }, { label: "Paid", right: true, render: (x) => money(x.paid) }, { label: "Balance", right: true, render: (x) => money(x.balance) }, { label: "Status", render: (x) => <span className="flex items-center gap-1.5"><StatusBadge status={x.status} />{x.overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] text-red-800">Overdue {x.daysOverdue}d</span>}</span> }]} />
            <Pager list={d.list} onPage={setPage} />
          </Section>
        )}
      </Gate>
    </ReportShell>
  );
}

/* ---------------------------------------------------------------------------------------------- orders */
const ORDER_STATUS_FILTERS = ["pending", "confirmed", "processing", "completed", "cancelled"];
export function OrdersView() {
  const { qs } = useRangeParams();
  const [q, setQ] = useState(""); const [status, setStatus] = useState(""); const [sort, setSort] = useState("date_desc"); const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const extra = qsOf({ q: dq, status, sort, page });
  const r = useReport("orders", qs, extra);
  const d = r.data?.report;
  const count = (s) => d.summary.byStatus.find((x) => x.status === s)?.count ?? 0;
  return (
    <ReportShell title="Orders" basis="Based on order date · uses the existing order statuses" rangeText={r.data?.range.text} action={<ExportButtons report="orders" qs={qs} extra={qsOf({ q: dq, status, sort })} />}>
      <Gate state={r}>
        {d && (
          <>
            <Cards items={[["Total orders", d.summary.total], ["Pending", count("pending")], ["Confirmed", count("confirmed")], ["Processing", count("processing")], ["Completed", count("completed")], ["Cancelled", count("cancelled")], ["Average order value", money(d.summary.averageOrderValue), `${d.summary.valuedOrders} invoiced, non-cancelled orders`]]} />
            <Section title="Orders by status"><Donut slices={d.summary.byStatus.map((s, i) => ({ name: label(s.status), value: s.count, color: COLORS[i % COLORS.length] }))} /></Section>
            <Section title="Orders over time"><TrendChart points={trendPoints(d.byDate, "count")} money={false} granularity={d.byDate.granularity} name="Orders" /></Section>
            <Section title="Orders by customer"><DataTable rows={d.byCustomer} columns={[{ label: "Customer", render: (x) => customerLink(x, x.name) }, { label: "Orders", right: true, render: (x) => x.orders }, { label: "Invoiced value", right: true, render: (x) => money(x.value) }]} /></Section>
          </>
        )}
        <Section title="Order records">
          <Tools>
            <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search order number or customer" />
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status" className={inputClass}><option value="">All statuses</option>{ORDER_STATUS_FILTERS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
            <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} />
          </Tools>
          {d && (
            <>
              <DataTable rows={d.list.rows} rowKey={(x) => x.id} empty="No orders match this period or search."
                columns={[{ label: "Order", render: (x) => <L href={`/orders/${x.id}`}>{x.orderNumber}</L> }, { label: "Date", render: (x) => formatDate(x.orderDate) }, { label: "Customer", render: (x) => customerLink(x) }, { label: "Status", render: (x) => <StatusBadge status={x.status} /> }, { label: "Invoice total", right: true, render: (x) => (x.invoiceTotal === null ? "—" : money(x.invoiceTotal)) }]} />
              <Pager list={d.list} onPage={setPage} />
            </>
          )}
        </Section>
      </Gate>
    </ReportShell>
  );
}

/* -------------------------------------------------------------------------------------------- products */
export function ProductsView() {
  const { qs } = useRangeParams();
  const r = useReport("products", qs);
  const d = r.data?.report;
  const cols = (first) => [...first, { label: "Quantity", right: true, render: (x) => x.quantityText }, { label: "Orders", right: true, render: (x) => x.orders }, { label: "Value", right: true, render: (x) => money(x.value) }];
  return (
    <ReportShell title="Hair products" basis="Based on order date · saved order-item prices, never today's catalogue · cancelled orders excluded" rangeText={r.data?.range.text} action={<ExportButtons report="products" qs={qs} />}>
      <Gate state={r}>
        {d && (
          <>
            <Cards items={[["Sales value", money(d.summary.value), "Item lines only, shipping excluded"], ["Orders", d.summary.orders], ["Order lines", d.summary.lines]]} />
            <p className="mb-3 text-xs text-muted">Quantities are shown in their own units (kg, bundles, pieces) and are never added across different units.</p>
            <Section title="Revenue by hair category"><Donut slices={colorize(d.categoryRevenue, "name", "value")} money /></Section>
            <Section title="Quantity and value by category"><DataTable rows={d.byCategory} columns={cols([{ label: "Category", render: (x) => x.category }])} /></Section>
            <Section title="By style"><DataTable rows={d.bySubtype} columns={cols([{ label: "Category", render: (x) => x.category }, { label: "Style", render: (x) => x.subtype }])} /></Section>
            <Section title="By length"><DataTable rows={d.byLength} columns={cols([{ label: "Category", render: (x) => x.category }, { label: "Length", render: (x) => `${x.length}"` }])} /></Section>
            <Section title="Most frequently ordered products" hint="Ranked by number of orders"><DataTable rows={d.frequent} columns={cols([{ label: "Product", render: (x) => `${x.category} · ${x.subtype} · ${x.length}"` }])} /></Section>
          </>
        )}
      </Gate>
    </ReportShell>
  );
}

/* ------------------------------------------------------------------------------------------- shipments */
const SHIP_FILTERS = ["ready_for_dispatch", "dispatched", "in_transit", "out_for_delivery", "delivered", "delayed", "returned", "cancelled"];
export function ShipmentsView() {
  const { qs } = useRangeParams();
  const [q, setQ] = useState(""); const [status, setStatus] = useState(""); const [sort, setSort] = useState("date_desc"); const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const extra = qsOf({ q: dq, status, sort, page });
  const r = useReport("shipments", qs, extra);
  const d = r.data?.report;
  return (
    <ReportShell title="Shipments" basis="Based on shipping date · read from the shipments records" rangeText={r.data?.range.text} action={<ExportButtons report="shipments" qs={qs} extra={qsOf({ q: dq, status, sort })} />}>
      <Gate state={r}>
        {d && (
          <>
            <Cards items={[["Total shipments", d.summary.total], ["Dispatched", d.summary.dispatched], ["In transit", d.summary.inTransit + d.summary.outForDelivery, "Incl. out for delivery"], ["Delivered", d.summary.delivered], ["Delayed", d.summary.delayed, "Delayed status or past expected date"], ["Returned", d.summary.returned]]} />
            {d.summary.total === 0 && <p className="mb-3 rounded-xl border border-line bg-cream p-3 text-sm text-muted">No shipments are recorded for this period yet. Shipment reports fill in as shipments are created.</p>}
            <Section title="Shipment status"><Donut slices={d.statusDistribution.map((s, i) => ({ name: label(s.status), value: s.count, color: COLORS[i % COLORS.length] }))} /></Section>
            <Section title="Shipments over time"><TrendChart points={trendPoints(d.byShippingDate, "count")} money={false} granularity={d.byShippingDate.granularity} name="Shipments" /></Section>
            <Section title="By courier"><DataTable rows={d.byCourier} empty="No couriers recorded." columns={[{ label: "Courier", render: (x) => x.name }, { label: "Shipments", right: true, render: (x) => x.total }, { label: "Delivered", right: true, render: (x) => x.delivered }, { label: "In transit", right: true, render: (x) => x.inTransit }, { label: "Delayed", right: true, render: (x) => x.delayed }, { label: "Returned", right: true, render: (x) => x.returned }]} /></Section>
            <Section title="Delivery performance" hint={`${d.summary.onTimeDeliveries} of ${d.summary.deliveredCount} delivered on or before the expected date`}><DataTable rows={d.deliveryPerformance} rowKey={(x) => x.date} empty="No deliveries in this period." columns={[{ label: "Delivered on", render: (x) => formatDate(x.date) }, { label: "Delivered", right: true, render: (x) => x.delivered }, { label: "On time", right: true, render: (x) => x.onTime }, { label: "Late", right: true, render: (x) => x.late }]} /></Section>
          </>
        )}
        <Section title="Shipment records">
          <Tools>
            <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search shipment, order, tracking or customer" />
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status" className={inputClass}><option value="">All statuses</option>{SHIP_FILTERS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
            <SortSelect value={sort} onChange={(v) => { setSort(v); setPage(1); }} options={[["date_desc", "Newest first"], ["date_asc", "Oldest first"]]} />
          </Tools>
          {d && (
            <>
              <DataTable rows={d.list.rows} rowKey={(x) => x.id} empty="No shipments match this period or search."
                columns={[{ label: "Shipment", render: (x) => x.shipmentNumber }, { label: "Order", render: (x) => <L href={`/orders/${x.orderId}`}>{x.orderNumber}</L> }, { label: "Customer", render: (x) => x.customerName ?? "—" }, { label: "Courier", render: (x) => x.courier }, { label: "Shipped", render: (x) => formatDate(x.shippingDate) }, { label: "Expected", render: (x) => (x.expectedDate ? formatDate(x.expectedDate) : "—") }, { label: "Status", render: (x) => <span>{label(x.status)}{x.late && x.status !== "delayed" ? " (late)" : ""}</span> }]} />
              <Pager list={d.list} onPage={setPage} />
            </>
          )}
        </Section>
      </Gate>
    </ReportShell>
  );
}
