import "server-only";
import { getRange, todayInTimezone } from "./dates.js";
import { getBusinessTimezone } from "@/lib/settings/timezone";
import { summarizeFinance, orderInvoiceTotal } from "./finance.js";
import { OPEN_ORDER_STATUSES, COMPLETED_ORDER_STATUSES } from "./statuses.js";

export class DashboardError extends Error {}

const PAGE = 1000;

function unwrap({ data, count, error }) {
  if (error) throw new DashboardError("Database query failed");
  return { data, count };
}

async function fetchAll(makeQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = unwrap(await makeQuery().range(from, from + PAGE - 1));
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/** All privileged reads for the dashboard. `supabase` must come from getAdminSupabase(). */
export async function loadDashboard(supabase, range, now = new Date()) {
  const timeZone = await getBusinessTimezone();
  const period = getRange(range, now, timeZone);
  const month = getRange("month", now, timeZone);

  const orderCount = (statuses) => {
    let q = supabase.from("orders").select("id", { count: "exact", head: true });
    if (period.from) q = q.gte("order_date", period.from).lte("order_date", period.to);
    return statuses ? q.in("status", statuses) : q;
  };
  let recentQuery = supabase
    .from("orders")
    .select("id, order_number, order_date, status, customers(name), invoices(total_usd, status)")
    .order("order_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5);
  if (period.from) recentQuery = recentQuery.gte("order_date", period.from).lte("order_date", period.to);

  const [customers, total, open, completed, recent, invoices, payments] = await Promise.all([
    supabase.from("customers").select("id", { count: "exact", head: true }),
    orderCount(null),
    orderCount(OPEN_ORDER_STATUSES),
    orderCount(COMPLETED_ORDER_STATUSES),
    recentQuery,
    fetchAll(() =>
      supabase.from("invoices").select("id, status, issue_date, total_usd, amount_paid_usd, balance_due_usd").order("id")
    ),
    fetchAll(() =>
      supabase.from("payments").select("id, amount_usd, payment_date, invoices(status)").order("id")
    ),
  ]);

  const finance = summarizeFinance(
    invoices,
    payments.map((p) => ({ ...p, invoice_status: p.invoices?.status })),
    month
  );

  return {
    range,
    timezone: timeZone,
    today: todayInTimezone(now, timeZone),
    period,
    overview: {
      customers: unwrap(customers).count ?? 0,
      orders: unwrap(total).count ?? 0,
      pendingOrders: unwrap(open).count ?? 0,
      completedOrders: unwrap(completed).count ?? 0,
    },
    financial: finance,
    recentOrders: unwrap(recent).data.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      orderDate: o.order_date,
      status: o.status,
      customerName: o.customers?.name ?? "—",
      invoiceTotal: orderInvoiceTotal(o.invoices),
    })),
  };
}
