"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, FileText, Image as ImageIcon, Globe2, ShieldCheck, Info, ChevronRight } from "lucide-react";
import { apiFetch } from "@/lib/customers/client";
import { btnPrimary, btnSecondary, card, PageHeader, ErrorBox } from "@/components/customers/ui";
import { MAX_LOGO_BYTES, LOGO_TYPES, passwordProblems } from "@/lib/settings/schema";
import { Field, inputCls, areaCls, useSettings, SettingsShell, Loader, Notice, NeedsSql, Panel } from "./shared";

const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Shared save handling: busy flag (prevents double submit), field errors, success/error banners. */
function useSave() {
  const [state, setState] = useState({ busy: false, errors: {}, message: "", error: "" });
  const run = async (work) => {
    if (state.busy) return null;
    setState({ busy: true, errors: {}, message: "", error: "" });
    try {
      const result = await work();
      setState({ busy: false, errors: {}, message: "Saved", error: "" });
      return result;
    } catch (e) {
      setState({ busy: false, errors: e.fields ?? {}, message: "", error: e.fields ? "Please correct the highlighted fields." : e.message });
      return null;
    }
  };
  return { ...state, run, clear: () => setState((s) => ({ ...s, message: "" })) };
}
const Banners = ({ save }) => (
  <>
    {save.message && <Notice>{save.message}</Notice>}
    {save.error && <Notice kind="error">{save.error}</Notice>}
  </>
);

/* ---------------------------------------------------------------------------------------------- hub */
const SECTIONS = [
  ["/settings/business", "Business Information", "Name, address, phone, email, website", Building2],
  ["/settings/invoice", "Invoice Settings", "Prefix, terms, due days, footer", FileText],
  ["/settings/branding", "Branding & Logo", "Logo used in the app and on new invoices", ImageIcon],
  ["/settings/preferences", "Currency & Regional", "USD, date format, business time zone", Globe2],
  ["/settings/security", "Admin Account & Security", "Change your password", ShieldCheck],
  ["/settings/about", "Application Information", "Version and technology", Info],
];
export function SettingsHub() {
  const s = useSettings("/api/settings/invoice");
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Settings" subtitle={s.data ? s.data.business.business_name : "Business configuration"} />
      {s.error && <div className="mb-4"><ErrorBox message={s.error} onRetry={s.reload} /></div>}
      <div className="space-y-2">
        {SECTIONS.map(([href, title, text, Icon]) => (
          <Link key={href} href={href} className={`${card} flex items-center gap-3 p-4`}>
            <Icon size={22} className="shrink-0 text-gold-deep" />
            <span className="min-w-0 flex-1"><span className="block font-medium text-ink">{title}</span><span className="block text-xs text-muted">{text}</span></span>
            <ChevronRight size={18} className="text-muted" />
          </Link>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- business */
export function BusinessForm() {
  const s = useSettings("/api/settings/business");
  return (
    <SettingsShell title="Business Information" subtitle="Shown on your invoices and documents">
      <Loader state={s}><BusinessInner data={s.data} /></Loader>
    </SettingsShell>
  );
}
function BusinessInner({ data }) {
  const [v, setV] = useState(data.business);
  const save = useSave();
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); save.clear(); };
  const submit = async (e) => {
    e.preventDefault();
    const r = await save.run(() => apiFetch("/api/settings/business", json("PATCH", v)));
    if (r) setV(r.business);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Banners save={save} />
      <Panel>
        <Field label="Business name" name="business_name" required error={save.errors.business_name}><input id="business_name" className={inputCls} value={v.business_name} onChange={set("business_name")} maxLength={200} /></Field>
        <Field label="Address" name="address" error={save.errors.address} hint="Printed under the business name on invoices. Use new lines for each address line."><textarea id="address" rows={4} className={areaCls} value={v.address} onChange={set("address")} maxLength={500} /></Field>
        <Field label="Phone number" name="phone" error={save.errors.phone}><input id="phone" inputMode="tel" className={inputCls} value={v.phone} onChange={set("phone")} maxLength={30} /></Field>
        <Field label="Email address" name="email" error={save.errors.email}><input id="email" type="email" className={inputCls} value={v.email} onChange={set("email")} maxLength={255} /></Field>
        <Field label="Website" name="website" error={save.errors.website}><input id="website" className={inputCls} value={v.website} onChange={set("website")} maxLength={255} /></Field>
      </Panel>
      <p className="mb-3 text-xs text-muted">The logo is managed under <Link href="/settings/branding" className="underline">Branding & Logo</Link>.</p>
      <button type="submit" disabled={save.busy} className={`${btnPrimary} w-full sm:w-auto`}>{save.busy ? "Saving…" : "Save changes"}</button>
    </form>
  );
}

/* ------------------------------------------------------------------------------------------- invoice */
export function InvoiceSettingsForm() {
  const s = useSettings("/api/settings/invoice");
  return (
    <SettingsShell title="Invoice Settings" subtitle="Applies to invoices created after you save">
      <Loader state={s}><InvoiceInner data={s.data} /></Loader>
    </SettingsShell>
  );
}
function InvoiceInner({ data }) {
  const [v, setV] = useState(data.invoice);
  const save = useSave();
  const caps = data.capabilities;
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); save.clear(); };
  const submit = async (e) => {
    e.preventDefault();
    const body = { invoice_prefix: v.invoice_prefix, invoice_terms: v.invoice_terms };
    if (caps.dueDays) body.invoice_due_days = v.invoice_due_days;
    if (caps.footer) body.invoice_footer = v.invoice_footer;
    const r = await save.run(() => apiFetch("/api/settings/invoice", json("PATCH", body)));
    if (r) setV(r.invoice);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Banners save={save} />
      {(!caps.dueDays || !caps.footer) && <NeedsSql what="The due-date period and footer message" />}
      <Panel title="Numbering">
        <Field label="Invoice prefix" name="invoice_prefix" required error={save.errors.invoice_prefix} hint="Letters, digits and hyphens, up to 10. Numbering continues from the existing sequence (e.g. INV00067, INV00068). A new prefix only changes the letters on new invoices.">
          <input id="invoice_prefix" className={inputCls} value={v.invoice_prefix} onChange={set("invoice_prefix")} maxLength={10} />
        </Field>
        <p className="text-sm text-muted">Currency: <strong className="text-ink">USD ($)</strong> only.</p>
      </Panel>
      <Panel title="Terms & due date">
        <Field label="Default terms and notes" name="invoice_terms" error={save.errors.invoice_terms} hint="Copied onto each new invoice when it is created. Existing invoices keep the terms they were created with.">
          <textarea id="invoice_terms" rows={4} className={areaCls} value={v.invoice_terms} onChange={set("invoice_terms")} maxLength={2000} />
        </Field>
        <Field label="Default due date period (days after invoice date)" name="invoice_due_days" error={save.errors.invoice_due_days}>
          <input id="invoice_due_days" type="number" min="0" max="365" step="1" inputMode="numeric" disabled={!caps.dueDays} className={inputCls} value={v.invoice_due_days} onChange={set("invoice_due_days")} />
        </Field>
        <Field label="Invoice footer message" name="invoice_footer" error={save.errors.invoice_footer} hint="Printed at the bottom of new invoices.">
          <input id="invoice_footer" disabled={!caps.footer} className={inputCls} value={v.invoice_footer} onChange={set("invoice_footer")} maxLength={300} />
        </Field>
      </Panel>
      <Panel title="Business details on invoices">
        <p className="text-sm text-muted">Invoices use your <Link href="/settings/business" className="underline">business information</Link> and <Link href="/settings/branding" className="underline">logo</Link>. New invoices keep a copy of those details, so changing them later does not alter an invoice that was already created.</p>
      </Panel>
      <button type="submit" disabled={save.busy} className={`${btnPrimary} w-full sm:w-auto`}>{save.busy ? "Saving…" : "Save changes"}</button>
    </form>
  );
}

/* ------------------------------------------------------------------------------------------ branding */
export function BrandingForm() {
  const s = useSettings("/api/settings/business");
  return (
    <SettingsShell title="Branding & Logo" subtitle="Used in the app and on new invoices">
      <Loader state={s}><BrandingInner data={s.data} /></Loader>
    </SettingsShell>
  );
}
function BrandingInner({ data }) {
  const router = useRouter();
  const [logo, setLogo] = useState(data.logo);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [fileError, setFileError] = useState("");
  const input = useRef(null);
  const save = useSave();
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (e) => {
    const f = e.target.files?.[0];
    setFileError(""); save.clear();
    if (!f) return;
    if (!LOGO_TYPES.includes(f.type)) { setFileError("Only PNG, JPG and WebP images are allowed."); e.target.value = ""; return; }
    if (f.size > MAX_LOGO_BYTES) { setFileError("The logo must be 1 MB or smaller."); e.target.value = ""; return; }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };
  const upload = async () => {
    const form = new FormData();
    form.append("logo", file);
    const r = await save.run(() => apiFetch("/api/settings/logo", { method: "POST", body: form }));
    if (r) { setLogo(r.logo); setFile(null); setPreview(""); if (input.current) input.current.value = ""; router.refresh(); }
  };
  const reset = async () => {
    if (!window.confirm("Go back to the built-in logo? New invoices will use it.")) return;
    const r = await save.run(() => apiFetch("/api/settings/logo", { method: "DELETE" }));
    if (r) { setLogo(r.logo); router.refresh(); }
  };
  const current = logo.path ? `/api/settings/logo?v=${encodeURIComponent(logo.version ?? "")}` : "/logo.png";
  return (
    <div>
      <Banners save={save} />
      {!data.capabilities.logo && <NeedsSql what="Logo upload" />}
      <Panel title="Current logo">
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current} alt="Current business logo" width={96} height={96} className="h-24 w-24 rounded-xl border border-line bg-white object-contain" />
          <p className="text-sm text-muted">{logo.path ? "Custom logo" : "Built-in logo"}</p>
        </div>
      </Panel>
      <Panel title="Upload a new logo">
        <Field label="Image (PNG, JPG or WebP, up to 1 MB)" name="logo" error={fileError || save.errors.logo}>
          <input ref={input} id="logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={!data.capabilities.logo} onChange={pick} className="block w-full text-sm text-ink file:mr-3 file:rounded-lg file:border-0 file:bg-cream file:px-3 file:py-2 file:text-ink" />
        </Field>
        {preview && (
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Preview of the new logo" width={96} height={96} className="h-24 w-24 rounded-xl border border-line bg-white object-contain" />
            <p className="text-sm text-muted">Preview. It is not used until you save.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={upload} disabled={!file || save.busy} className={btnPrimary}>{save.busy ? "Saving…" : "Save logo"}</button>
          {logo.path && <button type="button" onClick={reset} disabled={save.busy} className={btnSecondary}>Use built-in logo</button>}
        </div>
        <p className="text-xs text-muted">The image is checked, resized to fit a square and stored privately. Your current logo stays in use until the new one is saved.</p>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------------------------- preferences */
export function PreferencesForm() {
  const s = useSettings("/api/settings/preferences");
  return (
    <SettingsShell title="Currency & Regional" subtitle="How amounts and dates are interpreted">
      <Loader state={s}><PrefInner data={s.data} /></Loader>
    </SettingsShell>
  );
}
function PrefInner({ data }) {
  const [tz, setTz] = useState(data.preferences.business_timezone);
  const save = useSave();
  const submit = async (e) => {
    e.preventDefault();
    await save.run(() => apiFetch("/api/settings/preferences", json("PATCH", { business_timezone: tz })));
  };
  return (
    <form onSubmit={submit}>
      <Banners save={save} />
      {!data.capabilities.timezone && <NeedsSql what="Changing the business time zone" />}
      <Panel title="Currency">
        <p className="text-sm text-ink">US dollars (<strong>USD, $</strong>). Every amount in the app, invoices and reports is in USD. There is no currency conversion, and changing settings never reinterprets saved amounts.</p>
      </Panel>
      <Panel title="Dates">
        <p className="text-sm text-ink">Dates show as <strong>15 Dec 2026</strong> in the app and <strong>15/12/26</strong> on invoice PDFs, everywhere, so invoice and report dates always match.</p>
      </Panel>
      <Panel title="Business time zone">
        <Field label="Time zone" name="business_timezone" error={save.errors.business_timezone} hint="Decides what “today”, “this week” and “this month” mean on the dashboard, payments and reports. Saved invoice, order and payment dates do not change.">
          <select id="business_timezone" disabled={!data.capabilities.timezone} className={inputCls} value={tz} onChange={(e) => { setTz(e.target.value); save.clear(); }}>
            {data.timezones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </select>
        </Field>
      </Panel>
      <button type="submit" disabled={save.busy || !data.capabilities.timezone} className={`${btnPrimary} w-full sm:w-auto`}>{save.busy ? "Saving…" : "Save changes"}</button>
    </form>
  );
}

/* --------------------------------------------------------------------------------------- security */
export function SecurityForm() {
  const [v, setV] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const save = useSave();
  const [done, setDone] = useState(false);
  const problems = v.new_password ? passwordProblems(v.new_password) : [];
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); save.clear(); setDone(false); };
  const submit = async (e) => {
    e.preventDefault();
    const r = await save.run(() => apiFetch("/api/settings/security/password", json("PATCH", v)));
    if (r) { setV({ current_password: "", new_password: "", confirm_password: "" }); setDone(true); }
  };
  return (
    <SettingsShell title="Admin Account & Security" subtitle="Change the admin password">
      <form onSubmit={submit} noValidate autoComplete="off">
        {done && <Notice>Password changed. All other signed-in devices have been signed out; you stay signed in here.</Notice>}
        {save.error && <Notice kind="error">{save.error}</Notice>}
        <Panel>
          <Field label="Current password" name="current_password" required error={save.errors.current_password}><input id="current_password" type="password" autoComplete="current-password" className={inputCls} value={v.current_password} onChange={set("current_password")} /></Field>
          <Field label="New password" name="new_password" required error={save.errors.new_password}><input id="new_password" type="password" autoComplete="new-password" className={inputCls} value={v.new_password} onChange={set("new_password")} /></Field>
          {v.new_password && (
            <ul className="text-xs" aria-label="Password strength">
              {[["At least 10 characters"], ["A lowercase letter"], ["An uppercase letter"], ["A number"]].map(([r]) => (
                <li key={r} className={problems.includes(r) ? "text-muted" : "text-emerald-700"}>{problems.includes(r) ? "○" : "✓"} {r}</li>
              ))}
            </ul>
          )}
          <Field label="Confirm new password" name="confirm_password" required error={save.errors.confirm_password}><input id="confirm_password" type="password" autoComplete="new-password" className={inputCls} value={v.confirm_password} onChange={set("confirm_password")} /></Field>
        </Panel>
        <p className="mb-3 text-xs text-muted">Your password is never shown or stored in plain text. Changing it signs out every other device.</p>
        <button type="submit" disabled={save.busy} className={`${btnPrimary} w-full sm:w-auto`}>{save.busy ? "Changing…" : "Change password"}</button>
      </form>
    </SettingsShell>
  );
}
