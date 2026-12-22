import Link from "next/link";
import { formatUSD, formatDate } from "@/lib/format";

export const card = "rounded-2xl border border-champagne bg-ivory shadow-sm";

export function Skeleton({ className = "" }) {
  return <div className={`animate-pulse rounded-lg bg-champagne/60 ${className}`} />;
}

/** Link when the destination exists, otherwise a disabled block with a "Coming soon" badge. */
export function Destination({ link, className = "", children }) {
  if (link.available) return <Link href={link.href} className={className}>{children}</Link>;
  return (
    <div aria-disabled="true" title="Not available yet" className={`${className} cursor-not-allowed opacity-70`}>
      {children}
    </div>
  );
}

export const ComingSoon = () => (
  <span className="rounded-full bg-champagne px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink/70">
    Coming soon
  </span>
);

export function StatCard({ label, value, hint, link, icon: Icon, loading }) {
  return (
    <Destination link={link} className={`${card} block p-4`}>
      <div className="flex items-center justify-between text-gold-deep">
        <Icon size={20} />
        {!link.available && <ComingSoon />}
      </div>
      {loading ? <Skeleton className="mt-3 h-8 w-16" /> : <p className="mt-2 text-3xl font-semibold text-ink">{value}</p>}
      <p className="text-sm text-ink/70">{label}</p>
      {hint && <p className="text-[11px] text-ink/50">{hint}</p>}
    </Destination>
  );
}

export function FinanceColumn({ title, data, loading }) {
  const rows = [
    ["Total Invoiced", data?.invoiced],
    ["Total Received", data?.received],
    ["Outstanding Balance", data?.outstanding],
  ];
  return (
    <div className={`${card} p-4`}>
      <h3 className="text-xl font-semibold text-gold-deep">{title}</h3>
      <dl className="mt-2 divide-y divide-champagne/70">
        {rows.map(([label, v], i) => (
          <div key={label} className="flex items-center justify-between py-2">
            <dt className="text-sm text-ink/70">{label}</dt>
            <dd className={`font-semibold ${i === 2 ? "text-gold-deep" : "text-ink"}`}>
              {loading ? <Skeleton className="h-5 w-20" /> : formatUSD(v)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const STATUS_STYLE = {
  pending: "bg-amber-100 text-amber-800",
  confirmed: "bg-sky-100 text-sky-800",
  processing: "bg-indigo-100 text-indigo-800",
  completed: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-stone-200 text-stone-600",
  // invoice statuses
  unpaid: "bg-rose-100 text-rose-800",
  partially_paid: "bg-amber-100 text-amber-800",
  paid: "bg-emerald-100 text-emerald-800",
};

export function StatusBadge({ status }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[status] ?? "bg-champagne text-ink"}`}>
      {String(status).replace("_", " ")}
    </span>
  );
}

export function RecentOrders({ orders, loading, rangeLabel }) {
  return (
    <section className={`${card} p-4`}>
      <h3 className="text-xl font-semibold text-gold-deep">Recent Orders</h3>
      {loading ? (
        <div className="mt-3 space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : orders.length === 0 ? (
        <p className="mt-3 rounded-xl bg-cream py-8 text-center text-sm text-ink/60">
          No orders {rangeLabel === "All time" ? "yet" : `for ${rangeLabel.toLowerCase()}`}.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-champagne/70">
          {orders.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{o.orderNumber}</p>
                <p className="truncate text-sm text-ink/70">{o.customerName}</p>
                <p className="text-xs text-ink/50">{formatDate(o.orderDate)}</p>
              </div>
              <div className="shrink-0 text-right">
                <StatusBadge status={o.status} />
                <p className="mt-1 text-sm font-semibold text-ink">
                  {o.invoiceTotal === null ? <span className="font-normal text-ink/40">No invoice</span> : formatUSD(o.invoiceTotal)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
