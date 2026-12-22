"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, FileText } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { formatUSD } from "@/lib/format";
import { RANGE_KEYS, RANGE_LABELS } from "@/lib/reports/range.js";
import { card, btnSecondary, ErrorBox, PageHeader } from "@/components/customers/ui";
import { Skeleton } from "@/components/dashboard/parts";

export const COLORS = ["#B08A32", "#352A18", "#6B8F6B", "#B5654A", "#81745E", "#8A5A83", "#C9B27A", "#4F6D7A"];
export const inputClass = "h-10 rounded-xl border border-line bg-ivory px-3 text-sm text-ink focus:border-gold focus:outline-none";
export const label = (s) => String(s ?? "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** The date range lives in the URL (?range=month or ?range=custom&from=..&to=..) so it survives navigation and reloads. */
export function useRangeParams() {
  const sp = useSearchParams();
  const r = sp.get("range");
  const range = RANGE_KEYS.includes(r) ? r : "month";
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  const qs = range === "custom" ? `range=custom&from=${from}&to=${to}` : `range=${range}`;
  return { range, from, to, qs };
}

export function useReport(path, qs, extra = "") {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const [attempt, setAttempt] = useState(0);
  const abort = useRef(null);
  useEffect(() => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    apiFetch(`/api/reports/${path}?${qs}${extra ? `&${extra}` : ""}`, { signal: ctrl.signal })
      .then((data) => setState({ data, error: "", loading: false }))
      .catch((e) => { if (e.name !== "AbortError") setState((s) => ({ data: s.data, error: e.message, loading: false })); });
    return () => ctrl.abort();
  }, [path, qs, extra, attempt]);
  const reload = useCallback(() => { setState((s) => ({ ...s, loading: true, error: "" })); setAttempt((a) => a + 1); }, []);
  return { ...state, reload };
}

export function RangeFilter({ allowAll = false }) {
  const router = useRouter();
  const pathname = usePathname();
  const { range, from, to } = useRangeParams();
  const [cf, setCf] = useState(from);
  const [ct, setCt] = useState(to);
  const [err, setErr] = useState("");
  const go = (params) => router.replace(`${pathname}?${new URLSearchParams(params).toString()}`);
  const keys = RANGE_KEYS.filter((k) => allowAll || k !== "all");
  return (
    <div className="mb-4 space-y-2">
      <div role="tablist" aria-label="Date range" className="flex gap-2 overflow-x-auto pb-1">
        {keys.map((k) => (
          <button key={k} role="tab" aria-selected={range === k} type="button"
            onClick={() => (k === "custom" ? go({ range: "custom", from: cf || from, to: ct || to }) : go({ range: k }))}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${range === k ? "border-gold-deep bg-gold-deep text-ivory" : "border-line bg-ivory text-ink"}`}>
            {RANGE_LABELS[k]}
          </button>
        ))}
      </div>
      {range === "custom" && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault();
          if (!cf || !ct) return setErr("Choose both a start and an end date");
          if (cf > ct) return setErr("The start date must not be after the end date");
          setErr(""); go({ range: "custom", from: cf, to: ct });
        }}>
          <label className="text-xs text-muted">From<input type="date" value={cf} onChange={(e) => setCf(e.target.value)} className={`${inputClass} block`} /></label>
          <label className="text-xs text-muted">To<input type="date" value={ct} onChange={(e) => setCt(e.target.value)} className={`${inputClass} block`} /></label>
          <button type="submit" className="h-10 rounded-xl bg-gold-deep px-4 text-sm font-medium text-ivory">Apply</button>
          {err && <p role="alert" className="w-full text-sm text-red-700">{err}</p>}
        </form>
      )}
    </div>
  );
}

export function ExportButtons({ report, qs, extra = "" }) {
  const href = (f) => `/api/reports/export?report=${report}&format=${f}&${qs}${extra ? `&${extra}` : ""}`;
  return (
    <div className="flex gap-2">
      <a href={href("csv")} className={`${btnSecondary} inline-flex items-center gap-1.5 text-sm`}><Download size={15} />CSV</a>
      <a href={href("pdf")} className={`${btnSecondary} inline-flex items-center gap-1.5 text-sm`}><FileText size={15} />PDF</a>
    </div>
  );
}

export function ReportShell({ title, basis, rangeText, back = { href: "/reports", label: "Reports" }, children, action, allowAll, noRange }) {
  return (
    <div className="space-y-4">
      <PageHeader title={title} back={back} subtitle={basis} action={action} />
      {!noRange && <RangeFilter allowAll={allowAll} />}
      {rangeText && <p className="-mt-2 mb-2 text-xs text-muted">Showing: {rangeText}</p>}
      {children}
    </div>
  );
}

export function Gate({ state, children, skeleton = 4 }) {
  if (state.error && !state.data) return <ErrorBox message={state.error} onRetry={state.reload} />;
  if (!state.data) return <div className="grid gap-3 sm:grid-cols-2">{Array.from({ length: skeleton }, (_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>;
  return (
    <div className={state.loading ? "opacity-60 transition-opacity" : ""}>
      {state.error && <div className="mb-3"><ErrorBox message={state.error} onRetry={state.reload} /></div>}
      {children}
    </div>
  );
}

export function Cards({ items }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {items.map(([l, v, hint]) => (
        <div key={l} className={`${card} min-w-0 p-3`}>
          <p className="text-xs text-muted">{l}</p>
          <p className="truncate text-lg font-semibold text-ink">{v}</p>
          {hint && <p className="text-[11px] text-muted">{hint}</p>}
        </div>
      ))}
    </div>
  );
}

export function Section({ title, hint, children }) {
  return (
    <section className={`${card} mb-4 p-4`}>
      <h3 className="text-lg font-semibold text-ink">{title}</h3>
      {hint && <p className="mb-2 text-xs text-muted">{hint}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}
export const Empty = ({ text = "No records for this period." }) => <p className="py-6 text-center text-sm text-muted">{text}</p>;

/** Horizontal-scrolling table that stays readable on a phone. */
export function DataTable({ columns, rows, empty, rowKey }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-max text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {columns.map((c) => <th key={c.label} className={`px-2 py-2 font-medium ${c.right ? "text-right" : ""}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey ? rowKey(r) : i} className="border-b border-line/60 last:border-0">
              {columns.map((c) => <td key={c.label} className={`px-2 py-2 text-ink ${c.right ? "text-right tabular-nums" : ""}`}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const money = (n) => formatUSD(n);
export const L = ({ href, children }) => <Link href={href} className="text-gold-deep underline-offset-2 hover:underline">{children}</Link>;

export function Pager({ list, onPage }) {
  if (list.totalPages <= 1) return <p className="mt-2 text-xs text-muted">{list.total} {list.total === 1 ? "record" : "records"}</p>;
  return (
    <div className="mt-3 flex items-center justify-between text-sm">
      <button type="button" disabled={list.page <= 1} onClick={() => onPage(list.page - 1)} className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">Previous</button>
      <span className="text-muted">Page {list.page} of {list.totalPages} · {list.total} records</span>
      <button type="button" disabled={list.page >= list.totalPages} onClick={() => onPage(list.page + 1)} className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40">Next</button>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ charts (SVG) */
const nice = (max) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const compact = (n, isMoney) => { const a = Math.abs(n); const s = a >= 1e6 ? `${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(a / 1e3).toFixed(1)}k` : String(+a.toFixed(2)); return (isMoney ? "$" : "") + s; };

/** Bars (or a line when there are many points). points: [{ label, value, tip? }] */
export function TrendChart({ points, money: isMoney = true, name = "Amount", granularity = "day" }) {
  const [hover, setHover] = useState(null);
  if (!points.length || points.every((p) => !p.value)) return <Empty text="No data in this period." />;
  const W = 640, H = 220, L0 = 46, B = 28, T = 10, R = 8;
  const max = nice(Math.max(...points.map((p) => p.value)));
  const iw = W - L0 - R, ih = H - T - B;
  const step = iw / points.length;
  const bar = Math.max(2, Math.min(36, step * 0.7));
  const y = (v) => T + ih - (v / max) * ih;
  const everyN = Math.ceil(points.length / 8);
  const fmtLabel = (l) => (granularity === "month" ? l : l.slice(5));
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${name} over time`}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={L0} x2={W - R} y1={y(max * t)} y2={y(max * t)} stroke="#E8DEC8" strokeWidth="1" />
            <text x={L0 - 6} y={y(max * t) + 3} textAnchor="end" fontSize="10" fill="#81745E">{compact(max * t, isMoney)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = L0 + i * step + (step - bar) / 2;
          return (
            <g key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}>
              <rect x={L0 + i * step} y={T} width={step} height={ih} fill="transparent" />
              <rect x={x} y={y(p.value)} width={bar} height={Math.max(0, T + ih - y(p.value))} rx="2" fill={hover === i ? "#352A18" : "#B08A32"} />
              {i % everyN === 0 && <text x={x + bar / 2} y={H - 10} textAnchor="middle" fontSize="10" fill="#81745E">{fmtLabel(p.label)}</text>}
            </g>
          );
        })}
      </svg>
      <p className="min-h-5 text-center text-xs text-ink" aria-live="polite">
        {hover !== null ? `${points[hover].label}: ${isMoney ? money(points[hover].value) : points[hover].value}${points[hover].tip ? ` · ${points[hover].tip}` : ""}` : "Tap or hover a bar for its value"}
      </p>
    </div>
  );
}

/** Donut with a legend (the legend also carries the numbers, so nothing relies on colour alone). */
export function Donut({ slices, money: isMoney = false, empty }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const [hover, setHover] = useState(null);
  if (!total) return <Empty text={empty ?? "No data in this period."} />;
  const R = 54, C = 2 * Math.PI * R;
  const shown = slices.filter((s) => s.value > 0);
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((a, x) => a + (x.value / total) * C, 0));
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <svg viewBox="0 0 140 140" className="h-40 w-40 shrink-0 -rotate-90" role="img" aria-label="Distribution chart">
        {shown.map((s, i) => {
          const len = (s.value / total) * C;
          const el = <circle key={s.name} cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth={hover === s.name ? 22 : 18} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-starts[i]} onMouseEnter={() => setHover(s.name)} onMouseLeave={() => setHover(null)}><title>{`${s.name}: ${isMoney ? money(s.value) : s.value}`}</title></circle>;
          return el;
        })}
      </svg>
      <ul className="w-full min-w-0 flex-1 space-y-1.5 text-sm">
        {slices.map((s) => (
          <li key={s.name} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: s.color }} /><span className="truncate text-ink">{s.name}</span></span>
            <span className="shrink-0 tabular-nums text-muted">{isMoney ? money(s.value) : s.value} · {Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
export const colorize = (rows, nameKey, valueKey) => rows.map((r, i) => ({ name: label(r[nameKey]), value: r[valueKey], color: COLORS[i % COLORS.length] }));

export function SearchBox({ value, onChange, placeholder }) {
  return <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={`${inputClass} w-full sm:w-72`} />;
}
