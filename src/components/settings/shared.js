"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/customers/client";
import { card, PageHeader, ErrorBox } from "@/components/customers/ui";
import { Skeleton } from "@/components/dashboard/parts";

export const inputCls = "h-11 w-full rounded-xl border border-line bg-ivory px-3 text-base text-ink focus:border-gold focus:outline-none disabled:bg-cream disabled:text-muted";
export const areaCls = "w-full rounded-xl border border-line bg-ivory px-3 py-2 text-base text-ink focus:border-gold focus:outline-none";

export function Field({ label, name, error, hint, required, children }) {
  return (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium text-ink">
        {label}{required && <span className="text-gold-deep"> *</span>}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p id={`${name}-error`} role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** Loads a settings endpoint; exposes data, loading, error and reload. */
export function useSettings(path) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    apiFetch(path)
      .then((data) => live && setState({ data, error: "", loading: false }))
      .catch((e) => live && setState({ data: null, error: e.message, loading: false }));
    return () => { live = false; };
  }, [path, attempt]);
  const reload = useCallback(() => { setState((s) => ({ ...s, loading: true, error: "" })); setAttempt((a) => a + 1); }, []);
  return { ...state, reload, setData: (data) => setState((s) => ({ ...s, data })) };
}

export function SettingsShell({ title, subtitle, children }) {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={title} subtitle={subtitle} back={{ href: "/settings", label: "Settings" }} />
      {children}
    </div>
  );
}

export function Loader({ state, children }) {
  if (state.error) return <ErrorBox message={state.error} onRetry={state.reload} />;
  if (!state.data) return <div className="space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-24 w-full" /></div>;
  return children;
}

export function Notice({ kind = "success", children }) {
  const cls = kind === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : kind === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-800";
  return <div role={kind === "error" ? "alert" : "status"} className={`mb-4 rounded-xl border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

/** Shown when a setting needs the optional database update (docs/sql/006_settings.sql). */
export const NeedsSql = ({ what }) => (
  <Notice kind="warn">{what} is switched off until the database update <code className="rounded bg-cream px-1">docs/sql/006_settings.sql</code> has been run in the Supabase SQL Editor.</Notice>
);

export function Panel({ title, children }) {
  return (
    <section className={`${card} mb-4 space-y-4 p-4`}>
      {title && <h3 className="text-xl font-semibold text-ink">{title}</h3>}
      {children}
    </section>
  );
}
