"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Users, ShoppingBag, Clock, CheckCircle2, UserPlus, PlusCircle, FileText, ListOrdered, RefreshCw, AlertTriangle, BarChart3 } from "lucide-react";
import { formatDate } from "@/lib/format";
import { DASHBOARD_LINKS as L } from "@/lib/dashboard/routes";
import { card, Destination, ComingSoon, StatCard, FinanceColumn, RecentOrders, Skeleton } from "./parts";

const FILTERS = [
  ["today", "Today"],
  ["week", "This Week"],
  ["month", "This Month"],
  ["all", "All Time"],
];
const STALE_MS = 30_000;

export default function DashboardView() {
  const [range, setRange] = useState("month");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const lastLoad = useRef(0);
  const abort = useRef(null);
  const router = useRouter();

  const load = useCallback(async (r) => {
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    try {
      const res = await fetch(`/api/dashboard?range=${r}`, { signal: ctrl.signal, cache: "no-store" });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) throw new Error();
      setData(await res.json());
      setError("");
      lastLoad.current = Date.now();
    } catch (e) {
      if (e.name === "AbortError") return;
      setError("We couldn't load the dashboard data. Please try again.");
    }
    if (abort.current === ctrl) setLoading(false);
  }, [router]);

  const reload = useCallback((r) => { setLoading(true); setError(""); load(r); }, [load]);

  useEffect(() => { load(range); }, [range, load]);

  // Refresh when returning to the tab/app or via back-forward cache, without a manual reload.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current > STALE_MS) reload(range);
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [range, reload]);

  const o = data?.overview;
  const rangeLabel = FILTERS.find(([k]) => k === range)[1];
  const showSkeleton = loading && !data;
  const periodHint = range === "all" ? "All time" : rangeLabel;

  return (
    <div className="space-y-5">
      <section className={`${card} flex items-center gap-4 p-4`}>
        <Image src="/logo.png" alt="" width={56} height={56} className="rounded-full" priority />
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold tracking-[0.08em] text-gold-deep">MOONGILHAIRS</h2>
          <p className="text-sm text-ink">Welcome back</p>
          {data ? (
            <p className="text-xs text-ink/60">{formatDate(data.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
          ) : (
            <Skeleton className="mt-1 h-3 w-40" />
          )}
        </div>
        <button
          onClick={() => reload(range)}
          disabled={loading}
          aria-label="Refresh dashboard"
          className="ml-auto rounded-full p-2 text-gold-deep disabled:opacity-50"
        >
          <RefreshCw size={20} className={loading ? "animate-spin" : ""} />
        </button>
      </section>

      <div role="tablist" aria-label="Date filter" className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={range === key}
            onClick={() => { if (key !== range) { setLoading(true); setError(""); setRange(key); } }}
            className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium ${
              range === key ? "border-gold-deep bg-gold-deep text-ivory" : "border-champagne bg-ivory text-ink/70"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertTriangle size={20} className="shrink-0" />
          <p className="flex-1">{error}</p>
          <button onClick={() => reload(range)} className="rounded-lg bg-red-800 px-3 py-1.5 text-ivory">Retry</button>
        </div>
      )}

      {!(error && !data) && (
        <>
          <section aria-label="Business overview" className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard label="Total Customers" value={o?.customers} hint="All time" link={L.customers} icon={Users} loading={showSkeleton} />
            <StatCard label="Total Orders" value={o?.orders} hint={periodHint} link={L.orders} icon={ShoppingBag} loading={showSkeleton} />
            <StatCard label="Pending Orders" value={o?.pendingOrders} hint={`${periodHint} · incl. confirmed & processing`} link={L.orders} icon={Clock} loading={showSkeleton} />
            <StatCard label="Completed Orders" value={o?.completedOrders} hint={periodHint} link={L.orders} icon={CheckCircle2} loading={showSkeleton} />
          </section>

          <section aria-label="Financial summary" className="space-y-2">
            <h3 className="text-xl font-semibold text-ink">Financial Summary</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <FinanceColumn title="All Time" data={data?.financial.allTime} loading={showSkeleton} />
              <FinanceColumn title="This Month" data={data?.financial.thisMonth} loading={showSkeleton} />
            </div>
            {data && !data.financial.reconciled && (
              <p className="text-xs text-amber-800">Note: recorded payments don’t match invoice paid amounts. Totals use invoice records.</p>
            )}
          </section>

          <RecentOrders orders={data?.recentOrders ?? []} loading={showSkeleton} rangeLabel={rangeLabel} />
        </>
      )}

      <section aria-label="Quick actions" className="space-y-2">
        <h3 className="text-xl font-semibold text-ink">Quick Actions</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Add Customer", L.addCustomer, UserPlus],
            ["Create Order", L.createOrder, PlusCircle],
            ["View Orders", L.orders, ListOrdered],
            ["View Invoices", L.invoices, FileText],
            ["Reports", L.reports, BarChart3],
          ].map(([label, link, Icon]) => (
            <Destination key={label} link={link} className={`${card} flex flex-col items-center gap-2 p-4 text-center`}>
              <Icon size={24} className="text-gold-deep" />
              <span className="text-sm font-medium text-ink">{label}</span>
              {!link.available && <ComingSoon />}
            </Destination>
          ))}
        </div>
      </section>
    </div>
  );
}
