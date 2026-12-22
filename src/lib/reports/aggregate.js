// Report calculations. PURE functions over plain row objects (no database, no framework), so every number the
// reports show can be unit tested. The service layer fetches and normalises rows; this file only adds them up.
//
// Money is summed in integer CENTS and quantities in integer THOUSANDTHS, then converted once for output.
// Source of truth per metric (never mixed):
//   Orders           orders.status / orders.order_date                      (cancelled orders are still orders; counted separately)
//   Sales            invoices.total_usd by invoices.issue_date              (cancelled invoice OR cancelled order excluded)
//   Product sales    order_items.line_total_usd snapshots by orders.order_date (cancelled orders excluded; shipping excluded)
//   Payments         payments.amount_usd by payments.payment_date           (payments on cancelled invoices excluded)
//   Outstanding      invoices.balance_due_usd                               (cancelled invoices excluded)
//   Shipments        shipments.status by shipments.shipping_date
import { eachDay, eachMonth, monthOf, daysBetween } from "./range.js";

export const cents = (v) => Math.round(Number(v ?? 0) * 100);
export const usd = (c) => c / 100;
const milli = (v) => Math.round(Number(v ?? 0) * 1000);
export const isCancelled = (s) => /^cancel/i.test(String(s ?? ""));
export const NO_METHOD_LABEL = "Not specified";
export const ORDER_STATUS_ORDER = ["pending", "confirmed", "processing", "completed", "cancelled"];
export const SHIPMENT_STATUS_ORDER = ["ready_for_dispatch", "dispatched", "in_transit", "out_for_delivery", "delivered", "delayed", "returned", "cancelled"];
const IN_FLIGHT = ["ready_for_dispatch", "dispatched", "in_transit", "out_for_delivery"];

const UNIT_WORDS = { kg: ["kg", "kg"], bundle: ["bundle", "bundles"], piece: ["piece", "pieces"], "100g_piece": ["100g piece", "100g pieces"] };
/** 1.5 kg · 3 bundles · 1 piece — quantities are always shown with their own unit, never added across units. */
export function qtyText(quantity, unit) {
  const q = Number(quantity);
  const [one, many] = UNIT_WORDS[unit] ?? [String(unit), String(unit)];
  return `${String(Number(q.toFixed(3)))} ${q === 1 ? one : many}`;
}

export const paymentRef = (id) => `PAY-${String(id).replace(/-/g, "").slice(0, 8).toUpperCase()}`;

function group(rows, keyFn, make, add) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    let g = m.get(k);
    if (!g) { g = make(r, k); m.set(k, g); }
    add(g, r);
  }
  return [...m.values()];
}
const sum = (rows, fn) => rows.reduce((s, r) => s + fn(r), 0);
const byDesc = (key) => (a, b) => b[key] - a[key] || String(a.name ?? a.label ?? "").localeCompare(String(b.name ?? b.label ?? ""));

export function paginate(rows, page, pageSize) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total, page, pageSize, totalPages };
}
const has = (q, ...fields) => {
  const t = String(q ?? "").trim().toLowerCase();
  return !t || fields.some((f) => String(f ?? "").toLowerCase().includes(t));
};

/**
 * Time series over the selected range. Daily buckets for ranges up to ~3 months, monthly beyond that (or when
 * forced). Empty buckets are kept so charts show real gaps; future days of the current period are not drawn.
 */
export function trend(rows, range, dateOf, centsOf, forceMonthly = false) {
  const dates = rows.map(dateOf).filter(Boolean).sort();
  let from = range.from ?? dates[0];
  let to = range.to ?? dates[dates.length - 1];
  if (!from || !to) return { granularity: "day", points: [] };
  if (range.today && to > range.today) to = range.today;
  const last = dates[dates.length - 1];
  if (last && last > to && (!range.to || last <= range.to)) to = last;
  if (from > to) return { granularity: "day", points: [] };
  const monthly = forceMonthly || daysBetween(from, to) > 92;
  const keys = monthly ? eachMonth(monthOf(from), monthOf(to)) : eachDay(from, to);
  const map = new Map(keys.map((k) => [k, { key: k, label: k, count: 0, cents: 0 }]));
  for (const r of rows) {
    const d = dateOf(r);
    if (!d) continue;
    const p = map.get(monthly ? monthOf(d) : d);
    if (p) { p.count += 1; p.cents += centsOf(r); }
  }
  return { granularity: monthly ? "month" : "day", points: [...map.values()].map((p) => ({ key: p.key, label: p.label, count: p.count, amount: usd(p.cents) })) };
}

// ------------------------------------------------------------------------------------------------ sales
/**
 * sales: [{ invoiceId, invoiceNumber, invoiceStatus, orderId, orderNumber, orderStatus, issueDate, customerId,
 *           customerName, subtotal, shipping, total, items: [{ category, subtype, length, unit, quantity, lineTotal }] }]
 */
export function salesReport(allSales, range, { q = "", sort = "date_desc", page = 1, pageSize = 25 } = {}) {
  const sales = allSales.filter((s) => !isCancelled(s.invoiceStatus) && !isCancelled(s.orderStatus));
  const totalC = sum(sales, (s) => cents(s.total));
  const orders = new Set(sales.map((s) => s.orderId)).size;
  const items = sales.flatMap((s) => s.items.map((i) => ({ ...i, customerName: s.customerName })));

  const byCategory = group(items, (i) => i.category, (i) => ({ name: i.category, valueC: 0, lines: 0 }), (g, i) => { g.valueC += cents(i.lineTotal); g.lines += 1; })
    .map((g) => ({ name: g.name, value: usd(g.valueC), lines: g.lines, share: totalItemsShare(g.valueC, items) }))
    .sort(byDesc("value"));
  const byCustomer = group(sales, (s) => s.customerId ?? s.customerName, (s) => ({ name: s.customerName ?? "Unknown customer", customerId: s.customerId, orders: 0, totalC: 0 }), (g, s) => { g.orders += 1; g.totalC += cents(s.total); })
    .map((g) => ({ name: g.name, customerId: g.customerId, orders: g.orders, total: usd(g.totalC) }))
    .sort(byDesc("total"));
  const detail = (keyFn, label) =>
    group(items, keyFn, (i) => ({ category: i.category, subtype: i.subtype, length: i.length, unit: i.unit, qM: 0, valueC: 0, lines: 0 }), (g, i) => { g.qM += milli(i.quantity); g.valueC += cents(i.lineTotal); g.lines += 1; })
      .map((g) => ({ category: g.category, [label]: g[label], unit: g.unit, quantity: g.qM / 1000, quantityText: qtyText(g.qM / 1000, g.unit), value: usd(g.valueC), lines: g.lines }))
      .sort(byDesc("value"));

  const rows = sales
    .filter((s) => has(q, s.invoiceNumber, s.orderNumber, s.customerName))
    .map((s) => ({ invoiceId: s.invoiceId, invoiceNumber: s.invoiceNumber, orderId: s.orderId, orderNumber: s.orderNumber, issueDate: s.issueDate, customerId: s.customerId, customerName: s.customerName, subtotal: s.subtotal, shipping: s.shipping, total: s.total }));
  const sorters = { date_desc: (a, b) => b.issueDate.localeCompare(a.issueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber), date_asc: (a, b) => a.issueDate.localeCompare(b.issueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber), total_desc: (a, b) => b.total - a.total, total_asc: (a, b) => a.total - b.total };
  rows.sort(sorters[sort] ?? sorters.date_desc);

  return {
    summary: { orders, sales: usd(totalC), shipping: usd(sum(sales, (s) => cents(s.shipping))), itemsSubtotal: usd(sum(sales, (s) => cents(s.subtotal))), averageOrderValue: orders ? usd(Math.round(totalC / orders)) : 0, excludedCancelled: allSales.length - sales.length },
    byDate: trend(sales, range, (s) => s.issueDate, (s) => cents(s.total)),
    byMonth: trend(sales, range, (s) => s.issueDate, (s) => cents(s.total), true),
    byCategory,
    byCustomer: byCustomer.slice(0, 15),
    topCategories: byCategory.slice(0, 5),
    topLengths: detail((i) => `${i.category}|${i.length}|${i.unit}`, "length").slice(0, 10),
    topSubtypes: detail((i) => `${i.category}|${i.subtype}|${i.unit}`, "subtype").slice(0, 10),
    list: paginate(rows, page, pageSize),
  };
}
function totalItemsShare(valueC, items) {
  const t = sum(items, (i) => cents(i.lineTotal));
  return t ? Math.round((valueC / t) * 1000) / 10 : 0;
}

// ---------------------------------------------------------------------------------------------- payments
/**
 * payments: [{ id, amount, date, method, transactionReference, invoiceId, invoiceNumber, invoiceStatus,
 *              invoiceTotal, invoicePaid, invoiceBalance, customerId, customerName }]
 * ctx.monthPayments: the same shape for the whole CURRENT month (for the fixed today / this-month cards)
 * ctx.openInvoices:  outstanding report rows (all time) for the "outstanding invoice balances" section
 */
export function paymentsReport(allPayments, ctx, { q = "", method, sort = "date_desc", page = 1, pageSize = 25 } = {}) {
  const range = ctx.range;
  const valid = allPayments.filter((p) => !isCancelled(p.invoiceStatus));
  const cancelled = allPayments.filter((p) => isCancelled(p.invoiceStatus));
  const month = (ctx.monthPayments ?? []).filter((p) => !isCancelled(p.invoiceStatus));
  const today = month.filter((p) => p.date === ctx.today);
  const mLabel = (p) => p.method || NO_METHOD_LABEL;
  const totalC = sum(valid, (p) => cents(p.amount));

  const byMethod = group(valid, mLabel, (p) => ({ name: mLabel(p), c: 0, count: 0 }), (g, p) => { g.c += cents(p.amount); g.count += 1; })
    .map((g) => ({ name: g.name, amount: usd(g.c), count: g.count, share: totalC ? Math.round((g.c / totalC) * 1000) / 10 : 0 }))
    .sort(byDesc("amount"));
  const byCustomer = group(valid, (p) => p.customerId ?? p.customerName, (p) => ({ name: p.customerName ?? "Unknown customer", customerId: p.customerId, c: 0, count: 0 }), (g, p) => { g.c += cents(p.amount); g.count += 1; })
    .map((g) => ({ name: g.name, customerId: g.customerId, amount: usd(g.c), count: g.count }))
    .sort(byDesc("amount"));
  const byInvoice = group(valid, (p) => p.invoiceId, (p) => ({ invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, customerName: p.customerName, customerId: p.customerId, invoiceTotal: p.invoiceTotal, invoicePaid: p.invoicePaid, invoiceBalance: p.invoiceBalance, c: 0, count: 0 }), (g, p) => { g.c += cents(p.amount); g.count += 1; })
    .map((g) => ({ invoiceId: g.invoiceId, invoiceNumber: g.invoiceNumber, customerName: g.customerName, customerId: g.customerId, received: usd(g.c), count: g.count, invoiceTotal: g.invoiceTotal, invoicePaid: g.invoicePaid, balance: g.invoiceBalance }))
    .sort(byDesc("received"));

  const open = (ctx.openInvoices ?? []).filter((i) => i.balance > 0);
  const rows = valid
    .filter((p) => (!method || mLabel(p) === method) && has(q, p.invoiceNumber, p.customerName, p.transactionReference, p.method, paymentRef(p.id)))
    .map((p) => ({ id: p.id, reference: paymentRef(p.id), date: p.date, method: p.method || null, amount: p.amount, transactionReference: p.transactionReference, invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, customerId: p.customerId, customerName: p.customerName }));
  const sorters = { date_desc: (a, b) => b.date.localeCompare(a.date), date_asc: (a, b) => a.date.localeCompare(b.date), total_desc: (a, b) => b.amount - a.amount, total_asc: (a, b) => a.amount - b.amount };
  rows.sort(sorters[sort] ?? sorters.date_desc);

  return {
    summary: {
      total: usd(totalC), count: valid.length, average: valid.length ? usd(Math.round(totalC / valid.length)) : 0,
      today: { amount: usd(sum(today, (p) => cents(p.amount))), count: today.length, date: ctx.today },
      month: { amount: usd(sum(month, (p) => cents(p.amount))), count: month.length },
      excludedCancelled: { count: cancelled.length, amount: usd(sum(cancelled, (p) => cents(p.amount))) },
    },
    byMethod,
    byDate: trend(valid, range, (p) => p.date, (p) => cents(p.amount)),
    byCustomer: byCustomer.slice(0, 15),
    byInvoice: byInvoice.slice(0, 25),
    partial: byInvoice.filter((i) => i.balance > 0).slice(0, 25),
    outstandingBalances: {
      total: usd(sum(open, (i) => cents(i.balance))),
      count: open.length,
      top: [...open].sort((a, b) => b.balance - a.balance).slice(0, 10),
    },
    list: paginate(rows, page, pageSize),
  };
}

// -------------------------------------------------------------------------------------------- outstanding
/** invoices: [{ id, invoiceNumber, status, issueDate, dueDate, total, paid, balance, customerId, customerName, orderId, orderNumber }] */
export function outstandingReport(allInvoices, today, { q = "", status, sort = "balance_desc", page = 1, pageSize = 25 } = {}) {
  const active = allInvoices
    .filter((i) => !isCancelled(i.status))
    .map((i) => {
      const overdue = i.balance > 0 && !!i.dueDate && i.dueDate < today; // computed; "overdue" is never stored as a status
      return { ...i, overdue, daysOverdue: overdue ? daysBetween(i.dueDate, today) : 0 };
    });
  const matching = active.filter((i) => has(q, i.invoiceNumber, i.customerName));
  const totals = {
    count: matching.length,
    invoiced: usd(sum(matching, (i) => cents(i.total))),
    paid: usd(sum(matching, (i) => cents(i.paid))),
    outstanding: usd(sum(matching, (i) => cents(i.balance))),
    overdue: usd(sum(matching.filter((i) => i.overdue), (i) => cents(i.balance))),
    counts: {
      unpaid: matching.filter((i) => i.status === "unpaid").length,
      partially_paid: matching.filter((i) => i.status === "partially_paid").length,
      paid: matching.filter((i) => i.status === "paid").length,
      overdue: matching.filter((i) => i.overdue).length,
    },
  };
  const filtered = matching.filter((i) => !status || (status === "overdue" ? i.overdue : i.status === status));
  const sorters = {
    balance_desc: (a, b) => b.balance - a.balance, balance_asc: (a, b) => a.balance - b.balance,
    due_asc: (a, b) => String(a.dueDate ?? "9999").localeCompare(String(b.dueDate ?? "9999")), due_desc: (a, b) => String(b.dueDate ?? "").localeCompare(String(a.dueDate ?? "")),
    date_desc: (a, b) => b.issueDate.localeCompare(a.issueDate), date_asc: (a, b) => a.issueDate.localeCompare(b.issueDate),
    total_desc: (a, b) => b.total - a.total, total_asc: (a, b) => a.total - b.total,
  };
  filtered.sort(sorters[sort] ?? sorters.balance_desc);
  return { summary: totals, list: paginate(filtered, page, pageSize) };
}

// -------------------------------------------------------------------------------------------------- orders
/** orders: [{ id, orderNumber, orderDate, status, customerId, customerName, invoiceTotal (null if none), invoiceStatus }] */
export function ordersReport(orders, range, { q = "", status, sort = "date_desc", page = 1, pageSize = 25 } = {}) {
  const byStatus = ORDER_STATUS_ORDER.map((s) => ({ status: s, count: orders.filter((o) => o.status === s).length }));
  const valued = orders.filter((o) => !isCancelled(o.status) && o.invoiceTotal !== null && !isCancelled(o.invoiceStatus));
  const valueC = sum(valued, (o) => cents(o.invoiceTotal));
  const byCustomer = group(orders, (o) => o.customerId ?? o.customerName, (o) => ({ name: o.customerName ?? "Unknown customer", customerId: o.customerId, orders: 0, c: 0 }), (g, o) => { g.orders += 1; if (!isCancelled(o.status) && o.invoiceTotal !== null && !isCancelled(o.invoiceStatus)) g.c += cents(o.invoiceTotal); })
    .map((g) => ({ name: g.name, customerId: g.customerId, orders: g.orders, value: usd(g.c) }))
    .sort(byDesc("orders"));
  const rows = orders
    .filter((o) => (!status || o.status === status) && has(q, o.orderNumber, o.customerName))
    .map((o) => ({ id: o.id, orderNumber: o.orderNumber, orderDate: o.orderDate, status: o.status, customerId: o.customerId, customerName: o.customerName, invoiceTotal: o.invoiceTotal }));
  const sorters = { date_desc: (a, b) => b.orderDate.localeCompare(a.orderDate) || a.orderNumber.localeCompare(b.orderNumber), date_asc: (a, b) => a.orderDate.localeCompare(b.orderDate) || a.orderNumber.localeCompare(b.orderNumber), total_desc: (a, b) => (b.invoiceTotal ?? -1) - (a.invoiceTotal ?? -1), total_asc: (a, b) => (a.invoiceTotal ?? Infinity) - (b.invoiceTotal ?? Infinity) };
  rows.sort(sorters[sort] ?? sorters.date_desc);
  return {
    summary: { total: orders.length, byStatus, valuedOrders: valued.length, salesValue: usd(valueC), averageOrderValue: valued.length ? usd(Math.round(valueC / valued.length)) : 0 },
    byDate: trend(orders, range, (o) => o.orderDate, () => 0),
    byCustomer: byCustomer.slice(0, 15),
    list: paginate(rows, page, pageSize),
  };
}

// ------------------------------------------------------------------------------------------------ products
/** items: [{ orderId, orderStatus, orderDate, category, subtype, length, unit, quantity, lineTotal }]  (order_items snapshots) */
export function productsReport(allItems) {
  const items = allItems.filter((i) => !isCancelled(i.orderStatus));
  const fold = (keyFn, shape) =>
    group(items, keyFn, (i) => ({ ...shape(i), qM: 0, valueC: 0, lines: 0, orderIds: new Set() }), (g, i) => { g.qM += milli(i.quantity); g.valueC += cents(i.lineTotal); g.lines += 1; g.orderIds.add(i.orderId); })
      .map(({ qM, valueC, orderIds, ...rest }) => ({ ...rest, quantity: qM / 1000, quantityText: qtyText(qM / 1000, rest.unit), value: usd(valueC), orders: orderIds.size }));
  const lenNum = (l) => parseFloat(String(l)) || 0;
  const combos = fold((i) => `${i.category}|${i.subtype}|${i.length}|${i.unit}`, (i) => ({ category: i.category, subtype: i.subtype, length: i.length, unit: i.unit }))
    .sort((a, b) => a.category.localeCompare(b.category) || String(a.subtype).localeCompare(String(b.subtype)) || lenNum(a.length) - lenNum(b.length) || a.unit.localeCompare(b.unit));
  const totalC = sum(items, (i) => cents(i.lineTotal));
  const categoryRevenue = group(items, (i) => i.category, (i) => ({ name: i.category, c: 0 }), (g, i) => { g.c += cents(i.lineTotal); })
    .map((g) => ({ name: g.name, value: usd(g.c), share: totalC ? Math.round((g.c / totalC) * 1000) / 10 : 0 }))
    .sort(byDesc("value"));
  return {
    summary: { lines: items.length, orders: new Set(items.map((i) => i.orderId)).size, value: usd(totalC), excludedCancelledLines: allItems.length - items.length },
    categoryRevenue,
    byCategory: fold((i) => `${i.category}|${i.unit}`, (i) => ({ category: i.category, unit: i.unit })).sort((a, b) => b.value - a.value),
    bySubtype: fold((i) => `${i.category}|${i.subtype}|${i.unit}`, (i) => ({ category: i.category, subtype: i.subtype, unit: i.unit })).sort((a, b) => a.category.localeCompare(b.category) || String(a.subtype).localeCompare(String(b.subtype)) || a.unit.localeCompare(b.unit)),
    byLength: fold((i) => `${i.category}|${i.length}|${i.unit}`, (i) => ({ category: i.category, length: i.length, unit: i.unit })).sort((a, b) => a.category.localeCompare(b.category) || lenNum(a.length) - lenNum(b.length) || a.unit.localeCompare(b.unit)),
    combos,
    frequent: [...combos].sort((a, b) => b.orders - a.orders || b.value - a.value).slice(0, 10),
  };
}

// ---------------------------------------------------------------------------------------------- shipments
/** rows: [{ id, shipmentNumber, status, courier, trackingNumber, shippingDate, expectedDate, actualDate, orderId, orderNumber, customerName }] */
export function shipmentsReport(rows, range, today, { q = "", status, sort = "date_desc", page = 1, pageSize = 25 } = {}) {
  const isLate = (s) => s.status === "delayed" || (IN_FLIGHT.includes(s.status) && !!s.expectedDate && s.expectedDate < today);
  const count = (s) => rows.filter((r) => r.status === s).length;
  const statusDistribution = SHIPMENT_STATUS_ORDER.map((s) => ({ status: s, count: count(s) }));
  const byCourier = group(rows, (r) => r.courier || "Not specified", (r) => ({ name: r.courier || "Not specified", total: 0, delivered: 0, inTransit: 0, delayed: 0, returned: 0 }), (g, r) => {
    g.total += 1;
    if (r.status === "delivered") g.delivered += 1;
    if (["dispatched", "in_transit", "out_for_delivery"].includes(r.status)) g.inTransit += 1;
    if (isLate(r)) g.delayed += 1;
    if (r.status === "returned") g.returned += 1;
  }).sort(byDesc("total"));
  const delivered = rows.filter((r) => r.status === "delivered" && r.actualDate);
  const performance = group(delivered, (r) => r.actualDate, (r) => ({ date: r.actualDate, delivered: 0, onTime: 0, late: 0 }), (g, r) => {
    g.delivered += 1;
    if (r.expectedDate && r.actualDate > r.expectedDate) g.late += 1; else g.onTime += 1;
  }).sort((a, b) => a.date.localeCompare(b.date));
  const list = rows
    .filter((r) => (!status || r.status === status) && has(q, r.shipmentNumber, r.trackingNumber, r.courier, r.orderNumber, r.customerName))
    .map((r) => ({ ...r, late: isLate(r) }));
  list.sort(sort === "date_asc" ? (a, b) => a.shippingDate.localeCompare(b.shippingDate) : (a, b) => b.shippingDate.localeCompare(a.shippingDate));
  return {
    summary: {
      total: rows.length, readyForDispatch: count("ready_for_dispatch"), dispatched: count("dispatched"), inTransit: count("in_transit"),
      outForDelivery: count("out_for_delivery"), delivered: count("delivered"), delayed: rows.filter(isLate).length, returned: count("returned"), cancelled: count("cancelled"),
      onTimeDeliveries: delivered.filter((r) => !r.expectedDate || r.actualDate <= r.expectedDate).length, deliveredCount: delivered.length,
    },
    statusDistribution,
    byCourier,
    deliveryPerformance: performance,
    byShippingDate: trend(rows, range, (r) => r.shippingDate, () => 0),
    list: paginate(list, page, pageSize),
  };
}
